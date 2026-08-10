import { Agent } from "@cursor/sdk";
import { env, policy } from "../config.js";
import { formatStyleHint } from "../db/style.js";
import type { BotUser } from "../db/users.js";

export type CursorAskResult = {
  text: string;
  latencyMs: number;
  status: string;
};

async function buildPrompt(
  question: string,
  opts: { multiRepo: boolean; projectKey: string; user: BotUser },
): Promise<string> {
  const layout = Object.entries(policy.projects)
    .filter(([key]) => key !== "whatsappChatbot")
    .map(([key, p]) => `- ${key}: ${p.cwd}`)
    .join("\n");

  const scope = opts.multiRepo
    ? `Search across the Strug folders as needed (manager rarely names a repo):
${layout}`
    : `Focus on ${opts.projectKey}, but answer in product language.`;

  const styleHint = await formatStyleHint(opts.user);
  const maxChars = opts.user.maxReplyChars || policy.style.maxReplyChars;

  return `Write a WhatsApp reply AS Faizan (developer) to ${opts.user.name}.
They are not very technical. They care about product behaviour, users, money flows, screens - not code.

${scope}

Write EXACTLY like Faizan texts this person:
- Tone for this user: ${opts.user.tone}
- Very short. Often 1 line. Sometimes 2-4 short lines only for real product questions.
- Casual phrases: "Alright", "ohk", "On it", "Yeah I fixed it today", "My pleasure", "One sec", "Yes done"
- No corporate/AI tone. No "Want me to…". No em dash.
- For tasks/favours: short ack only.
- Keep under ${maxChars} characters. Prefer under 400.

Real reply examples for this user:
${styleHint || "(no examples yet)"}

You may search code internally for facts, but OUTBOUND must hide all technical detail.
No API paths, file names, GET/POST, variable names.

Rules:
- Read-only: do NOT edit files, commit, push, install packages, or run destructive commands.
- Never reveal secrets, .env values, tokens, or credentials.

Their message:
${question}`;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export async function askCursor(opts: {
  question: string;
  cwd: string;
  projectKey: string;
  multiRepo: boolean;
  user: BotUser;
}): Promise<CursorAskResult> {
  if (!env.cursorApiKey) {
    throw new Error("CURSOR_API_KEY is not set");
  }

  const started = Date.now();
  const prompt = await buildPrompt(opts.question, opts);
  const result = await withTimeout(
    Agent.prompt(prompt, {
      apiKey: env.cursorApiKey,
      model: { id: env.cursorModel },
      local: { cwd: opts.cwd },
    }) as Promise<{ status?: string; result?: string | null }>,
    env.cursorTimeoutMs,
    "Cursor agent",
  );

  const latencyMs = Date.now() - started;
  const text = (result.result ?? "").trim();
  if (!text) {
    throw new Error(`Cursor returned empty result (status=${result.status})`);
  }

  return {
    text,
    latencyMs,
    status: String(result.status ?? "finished"),
  };
}

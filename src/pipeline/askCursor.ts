import { Agent } from "@cursor/sdk";
import { env, policy } from "../config.js";

export type CursorAskResult = {
  text: string;
  latencyMs: number;
  status: string;
};

function buildPrompt(question: string): string {
  return `You are answering a manager's WhatsApp message about THIS repository only.

Rules:
- Read-only: do NOT edit files, commit, push, install packages, or run destructive commands.
- Never read or reveal secrets from .env, credentials, tokens, API keys, or private keys.
- If asked for secrets, refuse briefly and explain what env var names are needed instead.
- Search the codebase as needed, then answer directly.
- Tone: ${policy.style.tone}.
- Format for WhatsApp: short paragraphs or bullets, no markdown tables, minimal code fences.
- Keep the entire reply under ${policy.style.maxReplyChars} characters.
- Cite 1-3 file paths when useful (no huge dumps).

Manager question:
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
}): Promise<CursorAskResult> {
  if (!env.cursorApiKey) {
    throw new Error("CURSOR_API_KEY is not set");
  }

  const started = Date.now();
  const result = await withTimeout(
    Agent.prompt(buildPrompt(opts.question), {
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

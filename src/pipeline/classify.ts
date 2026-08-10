import { env, policy, type ClassifyAction } from "../config.js";

export type Classification = {
  action: ClassifyAction;
  projectHint: string | null;
  reaction: string | null;
  source: "rules" | "llm" | "fallback";
};

function matchAny(text: string, patterns: string[]): boolean {
  const normalized = text.trim();
  for (const pattern of patterns) {
    try {
      if (new RegExp(pattern, "i").test(normalized)) return true;
    } catch {
      // skip invalid patterns
    }
  }
  return false;
}

function classifyByRules(text: string): Classification | null {
  if (matchAny(text, policy.ignorePatterns)) {
    return {
      action: "ignore",
      projectHint: null,
      reaction: null,
      source: "rules",
    };
  }
  if (matchAny(text, policy.reactPatterns)) {
    return {
      action: "react",
      projectHint: null,
      reaction: policy.style.defaultReaction,
      source: "rules",
    };
  }

  // Exact example match (fast path)
  const lower = text.trim().toLowerCase();
  for (const ex of policy.examples) {
    if (ex.text.trim().toLowerCase() === lower) {
      return {
        action: ex.action,
        projectHint: ex.projectHint ?? null,
        reaction:
          ex.reaction ??
          (ex.action === "react" ? policy.style.defaultReaction : null),
        source: "rules",
      };
    }
  }

  return null;
}

function buildLlmPrompt(text: string): {
  system: string;
  user: string;
} {
  const projectKeys = Object.keys(policy.projects);
  const examples = policy.examples
    .slice(0, 20)
    .map(
      (ex: (typeof policy.examples)[number]) =>
        `- text: ${JSON.stringify(ex.text)} => ${JSON.stringify({
          action: ex.action,
          projectHint: ex.projectHint ?? null,
          reaction: ex.reaction ?? null,
        })}`,
    )
    .join("\n");

  const system = `You classify WhatsApp messages from a manager for a codebase assistant bot.
Return ONLY valid JSON with keys: action, projectHint, reaction.
action must be one of: answer, react, ignore.
- react: thanks, acknowledgements, emoji-only, "ok/noted" — no text reply needed
- ignore: pure greetings with no question
- answer: anything that needs codebase knowledge or a substantive reply
projectHint: one of ${JSON.stringify(projectKeys)} or null
reaction: emoji string when action is react, else null
Be conservative: if unsure and it looks like a question, use answer.`;

  const user = `Examples:\n${examples}\n\nMessage:\n${JSON.stringify(text)}`;
  return { system, user };
}

async function classifyByLlm(text: string): Promise<Classification | null> {
  if (!env.classifierApiKey) return null;

  const { system, user } = buildLlmPrompt(text);
  const res = await fetch(`${env.classifierBaseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.classifierApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: env.classifierModel,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Classifier HTTP ${res.status}: ${body.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) return null;

  const parsed = JSON.parse(content) as {
    action?: string;
    projectHint?: string | null;
    reaction?: string | null;
  };

  const action = parsed.action;
  if (action !== "answer" && action !== "react" && action !== "ignore") {
    return null;
  }

  let projectHint = parsed.projectHint ?? null;
  if (projectHint && !policy.projects[projectHint]) {
    projectHint = null;
  }

  return {
    action,
    projectHint,
    reaction:
      parsed.reaction ??
      (action === "react" ? policy.style.defaultReaction : null),
    source: "llm",
  };
}

export async function classifyMessage(text: string): Promise<Classification> {
  const byRules = classifyByRules(text);
  if (byRules) return byRules;

  try {
    const byLlm = await classifyByLlm(text);
    if (byLlm) return byLlm;
  } catch (err) {
    console.warn("[classify] LLM failed, using fallback:", err);
  }

  // Fallback: treat as answerable question
  return {
    action: "answer",
    projectHint: null,
    reaction: null,
    source: "fallback",
  };
}

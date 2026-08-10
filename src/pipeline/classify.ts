import { env, policy, type ClassifyAction } from "../config.js";
import {
  looksLikeCodeQuestion,
  looksLikeShortReply,
  pickReaction,
  pickShortReply,
} from "./shortReply.js";

export type Classification = {
  action: ClassifyAction;
  projectHint: string | null;
  reaction: string | null;
  replyText: string | null;
  source: "rules" | "llm" | "heuristic" | "fallback";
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
      replyText: null,
      source: "rules",
    };
  }

  const reaction = pickReaction(text);
  if (reaction && matchAny(text, policy.reactPatterns)) {
    return {
      action: "react",
      projectHint: null,
      reaction,
      replyText: null,
      source: "rules",
    };
  }

  if (matchAny(text, policy.shortReplyPatterns ?? [])) {
    return {
      action: "reply",
      projectHint: null,
      reaction: null,
      replyText: pickShortReply(text),
      source: "rules",
    };
  }

  const lower = text.trim().toLowerCase();
  for (const ex of policy.examples) {
    if (ex.text.trim().toLowerCase() === lower) {
      return exampleToClassification(ex);
    }
  }

  return null;
}

function exampleToClassification(ex: (typeof policy.examples)[number]): Classification {
  return {
    action: ex.action,
    projectHint: ex.projectHint ?? null,
    reaction:
      ex.reaction ??
      (ex.action === "react" ? policy.style.defaultReaction : null),
    replyText: ex.replyText ?? (ex.action === "reply" ? pickShortReply(ex.text) : null),
    source: "rules",
  };
}

function classifyByHeuristics(text: string): Classification | null {
  if (looksLikeCodeQuestion(text)) {
    return {
      action: "answer",
      projectHint: null,
      reaction: null,
      replyText: null,
      source: "heuristic",
    };
  }

  const reaction = pickReaction(text);
  if (reaction && text.trim().length <= 50 && !looksLikeCodeQuestion(text)) {
    const lower = text.trim().toLowerCase();
    if (/^(thanks|thank you|thx|ty|ok|okay|noted|perfect|great|awesome|cool|alright|got it)/.test(lower)) {
      return {
        action: "react",
        projectHint: null,
        reaction,
        replyText: null,
        source: "heuristic",
      };
    }
  }

  if (looksLikeShortReply(text)) {
    return {
      action: "reply",
      projectHint: null,
      reaction: null,
      replyText: pickShortReply(text),
      source: "heuristic",
    };
  }

  return null;
}

function buildLlmPrompt(text: string): { system: string; user: string } {
  const projectKeys = Object.keys(policy.projects);
  const examples = policy.examples
    .slice(0, 25)
    .map((ex) =>
      `- text: ${JSON.stringify(ex.text)} => ${JSON.stringify({
        action: ex.action,
        projectHint: ex.projectHint ?? null,
        reaction: ex.reaction ?? null,
        replyText: ex.replyText ?? null,
      })}`,
    )
    .join("\n");

  const system = `You classify WhatsApp messages from Alfred (manager) for Faizan's auto-reply bot.
Return ONLY valid JSON: action, projectHint, reaction, replyText.

action must be one of:
- react: pure thanks/ack/emoji only — NO text reply (pick fitting emoji)
- reply: short casual WhatsApp (1 short sentence max) — availability, "on it", task ack, will merge, will rearrange — NO codebase lookup
- ignore: greeting only ("hi", "hey") with nothing else
- answer: ONLY when Alfred asks something that needs checking the product/codebase (how/what/where/why, conflicts, current behaviour, domain/SEO questions)

react emoji guide: thanks→🙏 or 👍, perfect/great→✅, funny/lol→😂, love it→❤️, noted/ok→👍
reply examples: "On it", "Yeah got a few mins what's up", "Got it will merge directly", "Sure I'll handle that"
Do NOT use answer for: favours, rearrange requests, "take care of X", "no pr needed", "got time?" — those are reply.
projectHint: usually null. Set only when clearly about ${JSON.stringify(projectKeys)}.
replyText: required when action=reply (short, human, no jargon). null otherwise.`;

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
    replyText?: string | null;
  };

  const action = parsed.action;
  if (action !== "answer" && action !== "react" && action !== "ignore" && action !== "reply") {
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
    replyText:
      action === "reply"
        ? (parsed.replyText?.trim() || pickShortReply(text))
        : null,
    source: "llm",
  };
}

export async function classifyMessage(text: string): Promise<Classification> {
  const byRules = classifyByRules(text);
  if (byRules) return byRules;

  const byHeuristic = classifyByHeuristics(text);
  if (byHeuristic) return byHeuristic;

  try {
    const byLlm = await classifyByLlm(text);
    if (byLlm) return byLlm;
  } catch (err) {
    console.warn("[classify] LLM failed, using fallback:", err);
  }

  // Safer fallback: short reply beats blasting Cursor on unknown text
  if (looksLikeCodeQuestion(text)) {
    return {
      action: "answer",
      projectHint: null,
      reaction: null,
      replyText: null,
      source: "fallback",
    };
  }

  return {
    action: "reply",
    projectHint: null,
    reaction: null,
    replyText: pickShortReply(text),
    source: "fallback",
  };
}

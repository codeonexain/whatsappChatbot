import { policy, type ClassifyAction } from "../config.js";

export type ReactionRule = {
  patterns: string[];
  reaction: string;
};

export type ShortReplyRule = {
  patterns: string[];
  replies: string[];
};

export function pickReaction(text: string): string | null {
  for (const rule of policy.reactRules ?? []) {
    if (matchAny(text, rule.patterns)) return rule.reaction;
  }
  if (matchAny(text, policy.reactPatterns)) {
    return policy.style.defaultReaction;
  }
  return null;
}

export function pickShortReply(text: string): string {
  for (const rule of policy.shortReplyRules ?? []) {
    if (matchAny(text, rule.patterns) && rule.replies.length > 0) {
      return rule.replies[Math.floor(Math.random() * rule.replies.length)];
    }
  }

  const lower = text.trim().toLowerCase();
  if (/\b(time|free|available|busy)\b/.test(lower)) {
    return pick(["Yeah got a few mins", "Yep what's up?", "Sure, shoot"]);
  }
  if (/\b(favour|favor|please|can you|take care|handle|fix|update|merge|move|rearrange)\b/.test(lower)) {
    return pick(["On it", "Alright", "Got it, working on it"]);
  }
  if (/\b(no pr|just merge|deploy|push)\b/.test(lower)) {
    return pick(["Got it, will merge directly", "Ok no PR"]);
  }
  if (/\b(check|look|see|verify)\b/.test(lower) && !/\?/.test(text)) {
    return pick(["Alright I will have look on it", "On it", "ohk"]);
  }

  return pick(["Alright", "Got it", "ohk", "On it"]);
}

function pick(items: string[]): string {
  return items[Math.floor(Math.random() * items.length)];
}

function matchAny(text: string, patterns: string[]): boolean {
  const normalized = text.trim();
  for (const pattern of patterns) {
    try {
      if (new RegExp(pattern, "i").test(normalized)) return true;
    } catch {
      // skip bad patterns
    }
  }
  return false;
}

/** True when message likely needs a codebase scan, not a casual ack. */
export function looksLikeCodeQuestion(text: string): boolean {
  const t = text.trim();
  if (!t) return false;

  if (/\?/.test(t)) return true;

  const questionSignals =
    /\b(how does|how do|how is|how are|what is|what are|where is|where are|why is|why does|are the|are they|does it|do we|showing up|without conflict|when i google|which repo|what env|can we make|could we make)\b/i;
  if (questionSignals.test(t)) return true;

  // Task requests with "can we please" are short replies, not Cursor
  if (/\bcan we please\b/i.test(t)) return false;

  // Explain / status / compare — needs lookup
  if (/\b(explain|clarify|difference between|vs\.|versus|status of|currently|right now)\b/i.test(t)) {
    return true;
  }

  return false;
}

/** True when a short human reply is enough (task ack, coordination, no lookup). */
export function looksLikeShortReply(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return false;

  if (looksLikeCodeQuestion(text)) return false;

  if (matchAny(text, policy.reactPatterns)) return false;

  const shortSignals =
    /\b(favour|favor|take care|handle this|will do|on it|no pr|just merge|rearrange|move .+ down|sidebar|home page order|got time|have time|you free|are you free|do u have time|hey do u|quick favour|quick favor|priorit|asap|urgent|first because)\b/i;
  if (shortSignals.test(t)) return true;

  // Very short non-question chatter
  if (t.length <= 35 && !/\?/.test(t)) return true;

  return false;
}

export function normalizeAction(action: string): ClassifyAction | null {
  if (action === "answer" || action === "react" || action === "reply" || action === "ignore") {
    return action;
  }
  return null;
}

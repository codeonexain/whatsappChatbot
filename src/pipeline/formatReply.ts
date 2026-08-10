import { policy } from "../config.js";

const AI_OFFER_LINE =
  /^(want me to|should i|let me know if|happy to|i can (also )?(draft|spec|walk|help)|shall i|do you want me to)\b.*$/gim;

export function formatReply(raw: string, maxReplyChars?: number): string {
  let text = raw.trim();

  // Strip common markdown chrome that looks noisy on WhatsApp
  text = text.replace(/^#{1,6}\s+/gm, "");
  text = text.replace(/\*\*/g, "*");
  text = text.replace(/```[\w]*\n?/g, "").replace(/```/g, "");

  // Soften AI / report-style openers
  text = text.replace(/^(hey alfred[,—\-– ]*)/i, "");
  text = text.replace(/^(short answer:\s*)/i, "");
  text = text.replace(/^(great question[,!.]?\s*)/i, "");
  text = text.replace(/^(according to (the )?(code|codebase|repo)[,:]?\s*)/i, "");
  text = text.replace(/\b(i checked (the )?(codebase|repo|backend|frontend)[^.!]*[.!]?\s*)/gi, "");

  // Remove em/en dashes (AI vibe) → comma or hyphen
  text = text.replace(/\s*[—–]\s*/g, ", ");

  // Drop trailing AI offer / CTA lines
  text = text
    .split(/\n+/)
    .filter((line) => !AI_OFFER_LINE.test(line.trim()))
    .join("\n");
  // Also strip offer sentences glued at the end of a paragraph
  text = text.replace(
    /\s*(Want me to|Should I|Let me know if|Happy to|Do you want me to)[^.?!\n]*[.?!]?\s*$/i,
    "",
  );

  // Drop bare file-path citations that slip through
  text = text.replace(/\b[\w./-]+\.(js|ts|tsx|jsx|py|go|java)\b/gi, "");
  text = text.replace(/\b(GET|POST|PUT|PATCH|DELETE)\s+\/\S+/gi, "");
  text = text.replace(/[ \t]{2,}/g, " ");
  text = text.replace(/,\s*,/g, ",");
  text = text.replace(/\n{3,}/g, "\n\n").trim();

  const max = maxReplyChars ?? policy.style.maxReplyChars;
  if (text.length <= max) return text;

  const sliced = text.slice(0, max - 20);
  const lastBreak = Math.max(
    sliced.lastIndexOf("\n"),
    sliced.lastIndexOf(". "),
    sliced.lastIndexOf(" "),
  );
  const cut = lastBreak > max * 0.5 ? sliced.slice(0, lastBreak) : sliced;
  return `${cut.trim()}…`;
}

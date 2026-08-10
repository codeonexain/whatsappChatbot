import { policy } from "../config.js";

export function formatReply(raw: string): string {
  let text = raw.trim();

  // Strip common markdown chrome that looks noisy on WhatsApp
  text = text.replace(/^#{1,6}\s+/gm, "");
  text = text.replace(/\*\*/g, "*");
  text = text.replace(/```[\w]*\n?/g, "").replace(/```/g, "");

  const max = policy.style.maxReplyChars;
  if (text.length <= max) return text;

  const sliced = text.slice(0, max - 20);
  const lastBreak = Math.max(
    sliced.lastIndexOf("\n"),
    sliced.lastIndexOf(". "),
    sliced.lastIndexOf(" "),
  );
  const cut = lastBreak > max * 0.5 ? sliced.slice(0, lastBreak) : sliced;
  return `${cut.trim()}…\n(truncated)`;
}

import { getSql } from "./neon.js";
import type { BotUser } from "./users.js";

export type StyleExample = {
  theirMessage: string;
  myReply: string;
};

/** @deprecated alias for older call sites */
export type LegacyStyleExample = {
  alfred: string;
  faizan: string;
};

export async function getStyleExamples(
  userId: number,
  limit = 12,
): Promise<StyleExample[]> {
  const db = getSql();
  const rows = await db`
    SELECT their_message, my_reply
    FROM style_examples
    WHERE user_id = ${userId}
    ORDER BY id DESC
    LIMIT ${limit}
  `;
  return rows.map((r) => ({
    theirMessage: String(r.their_message),
    myReply: String(r.my_reply ?? ""),
  }));
}

export async function addStyleExample(
  userId: number,
  theirMessage: string,
  myReply: string,
): Promise<void> {
  const theirs = theirMessage.trim();
  const mine = myReply.trim();
  if (!theirs || !mine) return;
  const db = getSql();
  await db`
    INSERT INTO style_examples (user_id, their_message, my_reply)
    VALUES (${userId}, ${theirs}, ${mine})
    ON CONFLICT (user_id, their_message) DO UPDATE SET
      my_reply = EXCLUDED.my_reply
  `;
}

export async function formatStyleHint(user: BotUser): Promise<string> {
  const pairs = (await getStyleExamples(user.id, 10)).filter((e) => e.myReply);
  if (pairs.length === 0) return "";
  return pairs
    .map(
      (e) =>
        `${user.name}: ${JSON.stringify(e.theirMessage)}\nYou: ${JSON.stringify(e.myReply)}`,
    )
    .join("\n\n");
}

export async function seedDefaultStyles(userId: number): Promise<void> {
  const seed: Array<[string, string]> = [
    ["Excellent thank you", ""],
    ["really... man", "Haha😅"],
    ["thank you so much", "My pleasure"],
    ["I think the videos section could use several upgrades as well tbh", "Alright I will have look on it"],
    ["Can we please remove the kyc on all things please", "ohk lets find some sol of it"],
    ["there is a section for split screen", "Yeah I fixed it today"],
    ["Did you have time to make the rearrangements (home page)", "Yes I have"],
    ["Ok. Confirm cursor before I step outside", "One sec"],
    ["ok. im really surprised how you are able to work on so many...", "Yeah I enjoy working on multiple"],
    ["do me a quick favour on the home page rearrange order", "On it"],
  ];

  for (const [their, mine] of seed) {
    if (!mine) continue;
    await addStyleExample(userId, their, mine);
  }
}

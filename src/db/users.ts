import { getSql } from "./neon.js";

export type BotUser = {
  id: number;
  name: string;
  phoneDigits: string;
  tone: string;
  maxReplyChars: number;
  paused: boolean;
  active: boolean;
};

function mapUser(row: Record<string, unknown>): BotUser {
  return {
    id: Number(row.id),
    name: String(row.name),
    phoneDigits: String(row.phone_digits),
    tone: String(row.tone),
    maxReplyChars: Number(row.max_reply_chars),
    paused: Boolean(row.paused),
    active: Boolean(row.active),
  };
}

function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

export async function listActiveUsers(): Promise<BotUser[]> {
  const db = getSql();
  const rows = await db`
    SELECT * FROM users WHERE active = TRUE ORDER BY id ASC
  `;
  return rows.map((r) => mapUser(r as Record<string, unknown>));
}

export async function findUserByPhone(phoneOrJid: string): Promise<BotUser | null> {
  const digits = digitsOnly(phoneOrJid);
  if (digits.length < 10) return null;

  const users = await listActiveUsers();
  for (const user of users) {
    if (
      user.phoneDigits === digits ||
      digits.endsWith(user.phoneDigits) ||
      (user.phoneDigits.endsWith(digits) && digits.length >= 10)
    ) {
      return user;
    }
  }
  return null;
}

export async function findUserById(id: number): Promise<BotUser | null> {
  const db = getSql();
  const rows = await db`SELECT * FROM users WHERE id = ${id} LIMIT 1`;
  if (!rows[0]) return null;
  return mapUser(rows[0] as Record<string, unknown>);
}

export async function upsertUser(opts: {
  name: string;
  phoneDigits: string;
  tone?: string;
}): Promise<BotUser> {
  const digits = digitsOnly(opts.phoneDigits);
  const tone = opts.tone ?? "casual WhatsApp from a teammate - short, warm, human";
  const db = getSql();
  const rows = await db`
    INSERT INTO users (name, phone_digits, tone)
    VALUES (${opts.name}, ${digits}, ${tone})
    ON CONFLICT (phone_digits) DO UPDATE SET
      name = EXCLUDED.name,
      tone = COALESCE(${opts.tone ?? null}, users.tone),
      active = TRUE,
      updated_at = NOW()
    RETURNING *
  `;
  return mapUser(rows[0] as Record<string, unknown>);
}

export async function setUserPaused(userId: number, paused: boolean): Promise<void> {
  const db = getSql();
  await db`
    UPDATE users SET paused = ${paused}, updated_at = NOW() WHERE id = ${userId}
  `;
}

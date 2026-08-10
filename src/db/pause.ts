import { getSql } from "./neon.js";

export type PauseState = {
  paused: boolean;
  updatedAt: string | null;
  reason: string | null;
};

export async function isPaused(): Promise<boolean> {
  const db = getSql();
  const rows = await db`SELECT paused FROM bot_control WHERE id = 1 LIMIT 1`;
  return Boolean(rows[0]?.paused);
}

export async function setPaused(paused: boolean, reason?: string): Promise<PauseState> {
  const db = getSql();
  const rows = await db`
    INSERT INTO bot_control (id, paused, reason, updated_at)
    VALUES (1, ${paused}, ${reason ?? null}, NOW())
    ON CONFLICT (id) DO UPDATE SET
      paused = EXCLUDED.paused,
      reason = EXCLUDED.reason,
      updated_at = NOW()
    RETURNING *
  `;
  const row = rows[0];
  return {
    paused: Boolean(row?.paused),
    updatedAt: row?.updated_at ? String(row.updated_at) : null,
    reason: row?.reason ? String(row.reason) : null,
  };
}

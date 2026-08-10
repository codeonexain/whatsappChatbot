import { getSql } from "./neon.js";
import type { ClassifyAction } from "../config.js";

export type EventInsert = {
  userId?: number | null;
  waMessageId?: string | null;
  chatJid?: string | null;
  inboundText?: string | null;
  action?: ClassifyAction | null;
  projectKey?: string | null;
  projectHint?: string | null;
  reaction?: string | null;
  outboundText?: string | null;
  cursorLatencyMs?: number | null;
  classifierSource?: string | null;
  error?: string | null;
  status?: string;
};

/** Boot hook — Neon migrate runs separately via initDb(). */
export function getDb(): void {
  // no-op for API compatibility
}

export async function insertEvent(row: EventInsert): Promise<number> {
  const db = getSql();
  if (row.waMessageId) {
    const existing = await db`
      SELECT id FROM events WHERE wa_message_id = ${row.waMessageId} LIMIT 1
    `;
    if (existing[0]) return Number(existing[0].id);
  }

  const inserted = await db`
    INSERT INTO events (
      user_id, wa_message_id, chat_jid, inbound_text, action, project_key, project_hint,
      reaction, outbound_text, cursor_latency_ms, classifier_source, error, status
    ) VALUES (
      ${row.userId ?? null},
      ${row.waMessageId ?? null},
      ${row.chatJid ?? null},
      ${row.inboundText ?? null},
      ${row.action ?? null},
      ${row.projectKey ?? null},
      ${row.projectHint ?? null},
      ${row.reaction ?? null},
      ${row.outboundText ?? null},
      ${row.cursorLatencyMs ?? null},
      ${row.classifierSource ?? null},
      ${row.error ?? null},
      ${row.status ?? "ok"}
    )
    RETURNING id
  `;
  return Number(inserted[0].id);
}

export async function updateEvent(
  id: number,
  patch: Partial<EventInsert> & { status?: string },
): Promise<void> {
  const db = getSql();
  const current = await db`SELECT * FROM events WHERE id = ${id} LIMIT 1`;
  if (!current[0]) return;
  const c = current[0];

  await db`
    UPDATE events SET
      user_id = ${patch.userId !== undefined ? patch.userId : c.user_id},
      wa_message_id = ${patch.waMessageId !== undefined ? patch.waMessageId : c.wa_message_id},
      chat_jid = ${patch.chatJid !== undefined ? patch.chatJid : c.chat_jid},
      inbound_text = ${patch.inboundText !== undefined ? patch.inboundText : c.inbound_text},
      action = ${patch.action !== undefined ? patch.action : c.action},
      project_key = ${patch.projectKey !== undefined ? patch.projectKey : c.project_key},
      project_hint = ${patch.projectHint !== undefined ? patch.projectHint : c.project_hint},
      reaction = ${patch.reaction !== undefined ? patch.reaction : c.reaction},
      outbound_text = ${patch.outboundText !== undefined ? patch.outboundText : c.outbound_text},
      cursor_latency_ms = ${patch.cursorLatencyMs !== undefined ? patch.cursorLatencyMs : c.cursor_latency_ms},
      classifier_source = ${patch.classifierSource !== undefined ? patch.classifierSource : c.classifier_source},
      error = ${patch.error !== undefined ? patch.error : c.error},
      status = ${patch.status !== undefined ? patch.status : c.status}
    WHERE id = ${id}
  `;
}

export async function getEventById(
  id: number,
): Promise<Record<string, unknown> | undefined> {
  const db = getSql();
  const rows = await db`SELECT * FROM events WHERE id = ${id} LIMIT 1`;
  return rows[0] as Record<string, unknown> | undefined;
}

export async function hasProcessedMessage(waMessageId: string): Promise<boolean> {
  const db = getSql();
  const rows = await db`
    SELECT id FROM events WHERE wa_message_id = ${waMessageId} LIMIT 1
  `;
  return Boolean(rows[0]);
}

export async function getLastProject(chatJid: string): Promise<string | null> {
  const db = getSql();
  const rows = await db`
    SELECT last_project_key FROM chat_state WHERE chat_jid = ${chatJid} LIMIT 1
  `;
  return rows[0]?.last_project_key ? String(rows[0].last_project_key) : null;
}

export async function setLastProject(
  chatJid: string,
  projectKey: string,
  userId?: number | null,
): Promise<void> {
  const db = getSql();
  await db`
    INSERT INTO chat_state (chat_jid, user_id, last_project_key, updated_at)
    VALUES (${chatJid}, ${userId ?? null}, ${projectKey}, NOW())
    ON CONFLICT (chat_jid) DO UPDATE SET
      user_id = COALESCE(EXCLUDED.user_id, chat_state.user_id),
      last_project_key = EXCLUDED.last_project_key,
      updated_at = NOW()
  `;
}

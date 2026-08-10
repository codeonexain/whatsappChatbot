import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { env, type ClassifyAction } from "../config.js";

type EventRow = {
  id: number;
  created_at: string;
  wa_message_id: string | null;
  chat_jid: string | null;
  inbound_text: string | null;
  action: ClassifyAction | null;
  project_key: string | null;
  project_hint: string | null;
  reaction: string | null;
  outbound_text: string | null;
  cursor_latency_ms: number | null;
  classifier_source: string | null;
  error: string | null;
  status: string;
};

type ChatStateRow = {
  chat_jid: string;
  last_project_key: string;
  updated_at: string;
};

type Store = {
  nextEventId: number;
  events: EventRow[];
  chatState: ChatStateRow[];
};

const storePath = () => path.join(env.dataDir, "bot-store.json");

let cache: Store | null = null;

function emptyStore(): Store {
  return { nextEventId: 1, events: [], chatState: [] };
}

function loadStore(): Store {
  if (cache) return cache;
  mkdirSync(env.dataDir, { recursive: true });
  if (!existsSync(storePath())) {
    cache = emptyStore();
    persist();
    return cache;
  }
  try {
    cache = JSON.parse(readFileSync(storePath(), "utf8")) as Store;
  } catch {
    cache = emptyStore();
  }
  if (!cache.nextEventId) cache.nextEventId = 1;
  if (!Array.isArray(cache.events)) cache.events = [];
  if (!Array.isArray(cache.chatState)) cache.chatState = [];
  return cache;
}

function persist(): void {
  if (!cache) return;
  mkdirSync(env.dataDir, { recursive: true });
  writeFileSync(storePath(), `${JSON.stringify(cache, null, 2)}\n`, "utf8");
}

/** Ensures store is loaded (called at boot). */
export function getDb(): Store {
  return loadStore();
}

export type EventInsert = {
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

export function insertEvent(row: EventInsert): number {
  const store = loadStore();
  if (row.waMessageId) {
    const existing = store.events.find((e) => e.wa_message_id === row.waMessageId);
    if (existing) return existing.id;
  }

  const id = store.nextEventId++;
  store.events.push({
    id,
    created_at: new Date().toISOString(),
    wa_message_id: row.waMessageId ?? null,
    chat_jid: row.chatJid ?? null,
    inbound_text: row.inboundText ?? null,
    action: row.action ?? null,
    project_key: row.projectKey ?? null,
    project_hint: row.projectHint ?? null,
    reaction: row.reaction ?? null,
    outbound_text: row.outboundText ?? null,
    cursor_latency_ms: row.cursorLatencyMs ?? null,
    classifier_source: row.classifierSource ?? null,
    error: row.error ?? null,
    status: row.status ?? "ok",
  });
  persist();
  return id;
}

export function updateEvent(
  id: number,
  patch: Partial<EventInsert> & { status?: string },
): void {
  const store = loadStore();
  const event = store.events.find((e) => e.id === id);
  if (!event) return;

  if (patch.waMessageId !== undefined) event.wa_message_id = patch.waMessageId ?? null;
  if (patch.chatJid !== undefined) event.chat_jid = patch.chatJid ?? null;
  if (patch.inboundText !== undefined) event.inbound_text = patch.inboundText ?? null;
  if (patch.action !== undefined) event.action = patch.action ?? null;
  if (patch.projectKey !== undefined) event.project_key = patch.projectKey ?? null;
  if (patch.projectHint !== undefined) event.project_hint = patch.projectHint ?? null;
  if (patch.reaction !== undefined) event.reaction = patch.reaction ?? null;
  if (patch.outboundText !== undefined) event.outbound_text = patch.outboundText ?? null;
  if (patch.cursorLatencyMs !== undefined) {
    event.cursor_latency_ms = patch.cursorLatencyMs ?? null;
  }
  if (patch.classifierSource !== undefined) {
    event.classifier_source = patch.classifierSource ?? null;
  }
  if (patch.error !== undefined) event.error = patch.error ?? null;
  if (patch.status !== undefined) event.status = patch.status;

  persist();
}

export function getEventById(id: number): Record<string, unknown> | undefined {
  const event = loadStore().events.find((e) => e.id === id);
  return event as Record<string, unknown> | undefined;
}

export function hasProcessedMessage(waMessageId: string): boolean {
  return loadStore().events.some((e) => e.wa_message_id === waMessageId);
}

export function getLastProject(chatJid: string): string | null {
  const row = loadStore().chatState.find((c) => c.chat_jid === chatJid);
  return row?.last_project_key ?? null;
}

export function setLastProject(chatJid: string, projectKey: string): void {
  const store = loadStore();
  const existing = store.chatState.find((c) => c.chat_jid === chatJid);
  if (existing) {
    existing.last_project_key = projectKey;
    existing.updated_at = new Date().toISOString();
  } else {
    store.chatState.push({
      chat_jid: chatJid,
      last_project_key: projectKey,
      updated_at: new Date().toISOString(),
    });
  }
  persist();
}

import postgres from "postgres";
import { env } from "../config.js";

let sql: ReturnType<typeof postgres> | null = null;

function connectionUrl(): string {
  const raw = env.databaseUrl;
  if (!raw) {
    throw new Error("DATABASE_URL is not set");
  }
  // channel_binding can break some Node TLS setups with Neon pooler
  return raw.replace(/([&?])channel_binding=require&?/g, "$1").replace(/[?&]$/, "");
}

export function getSql() {
  if (!sql) {
    sql = postgres(connectionUrl(), {
      ssl: "require",
      max: 5,
      idle_timeout: 20,
      connect_timeout: 30,
    });
  }
  return sql;
}

export async function closeSql(): Promise<void> {
  if (sql) {
    await sql.end({ timeout: 5 });
    sql = null;
  }
}

export async function migrate(): Promise<void> {
  const db = getSql();

  await db`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      phone_digits TEXT NOT NULL UNIQUE,
      tone TEXT NOT NULL DEFAULT 'casual WhatsApp from a teammate - short, warm, human',
      max_reply_chars INTEGER NOT NULL DEFAULT 700,
      paused BOOLEAN NOT NULL DEFAULT FALSE,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await db`
    CREATE TABLE IF NOT EXISTS style_examples (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      their_message TEXT NOT NULL,
      my_reply TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_id, their_message)
    )
  `;

  await db`
    CREATE TABLE IF NOT EXISTS events (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      wa_message_id TEXT,
      chat_jid TEXT,
      inbound_text TEXT,
      action TEXT,
      project_key TEXT,
      project_hint TEXT,
      reaction TEXT,
      outbound_text TEXT,
      cursor_latency_ms INTEGER,
      classifier_source TEXT,
      error TEXT,
      status TEXT NOT NULL DEFAULT 'ok'
    )
  `;

  await db`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_events_wa_message_id
      ON events(wa_message_id)
      WHERE wa_message_id IS NOT NULL
  `;

  await db`
    CREATE TABLE IF NOT EXISTS chat_state (
      chat_jid TEXT PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      last_project_key TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await db`
    CREATE TABLE IF NOT EXISTS bot_control (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      paused BOOLEAN NOT NULL DEFAULT FALSE,
      reason TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await db`
    INSERT INTO bot_control (id, paused)
    VALUES (1, FALSE)
    ON CONFLICT (id) DO NOTHING
  `;
}

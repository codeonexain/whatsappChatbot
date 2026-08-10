import { mkdirSync } from "node:fs";
import { assertRuntimeEnv, env } from "./config.js";
import { initDb } from "./db/init.js";
import { closeSql } from "./db/neon.js";
import { handleMessage } from "./pipeline/handleMessage.js";
import { startWhatsApp } from "./whatsapp/client.js";

async function main(): Promise<void> {
  if (!env.databaseUrl) {
    throw new Error("DATABASE_URL is required (Neon Postgres)");
  }

  mkdirSync(env.dataDir, { recursive: true });
  mkdirSync(env.authDir, { recursive: true });
  assertRuntimeEnv();
  await initDb();

  console.log("[boot] WhatsApp Manager Bot starting…");
  console.log(`[boot] data dir: ${env.dataDir}`);
  console.log(`[boot] policy: ${env.policyPath}`);
  console.log("[boot] storage: Neon Postgres");

  await startWhatsApp(handleMessage);

  const shutdown = async () => {
    console.log("\n[boot] shutting down…");
    await closeSql();
    process.exit(0);
  };
  process.on("SIGINT", () => {
    void shutdown();
  });
  process.on("SIGTERM", () => {
    void shutdown();
  });
}

main().catch(async (err) => {
  console.error("[boot] fatal:", err);
  await closeSql();
  process.exit(1);
});

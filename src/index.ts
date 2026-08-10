import { mkdirSync } from "node:fs";
import { assertRuntimeEnv, env } from "./config.js";
import { getDb } from "./db/log.js";
import { handleMessage } from "./pipeline/handleMessage.js";
import { startWhatsApp } from "./whatsapp/client.js";

async function main(): Promise<void> {
  mkdirSync(env.dataDir, { recursive: true });
  mkdirSync(env.authDir, { recursive: true });
  getDb();
  assertRuntimeEnv();

  console.log("[boot] WhatsApp Manager Bot starting…");
  console.log(`[boot] data dir: ${env.dataDir}`);
  console.log(`[boot] policy: ${env.policyPath}`);

  await startWhatsApp(handleMessage);

  const shutdown = () => {
    console.log("\n[boot] shutting down…");
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[boot] fatal:", err);
  process.exit(1);
});

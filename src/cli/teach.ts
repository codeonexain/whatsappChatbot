import { env, policy, reloadPolicy, type ClassifyAction } from "../config.js";
import { initDb } from "../db/init.js";
import { closeSql } from "../db/neon.js";
import { getEventById } from "../db/log.js";
import { addStyleExample } from "../db/style.js";
import { readFileSync, writeFileSync } from "node:fs";

function usage(): never {
  console.log(`Usage:
  npm run teach -- --id <eventId> --action <answer|react|reply|ignore> [--reaction 👍] [--reply "On it"] [--project <key>]

Updates policy.json examples and, for reply/answer pairs with --reply, stores a per-user style sample in Neon.`);
  process.exit(1);
}

function getArg(name: string): string | undefined {
  const idx = process.argv.indexOf(name);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

async function main(): Promise<void> {
  if (!env.databaseUrl) {
    throw new Error("DATABASE_URL is required");
  }
  await initDb();

  const idRaw = getArg("--id");
  const actionRaw = getArg("--action");
  if (!idRaw || !actionRaw) usage();

  const id = Number.parseInt(idRaw, 10);
  if (!Number.isFinite(id)) {
    console.error("Invalid --id");
    process.exit(1);
  }

  const action = actionRaw as ClassifyAction;
  if (action !== "answer" && action !== "react" && action !== "ignore" && action !== "reply") {
    console.error("--action must be answer | react | reply | ignore");
    process.exit(1);
  }

  const event = await getEventById(id);
  if (!event) {
    console.error(`Event ${id} not found`);
    process.exit(1);
  }

  const text = String(event.inbound_text ?? "").trim();
  if (!text) {
    console.error(`Event ${id} has empty inbound_text`);
    process.exit(1);
  }

  const reaction = getArg("--reaction") ?? policy.style.defaultReaction;
  const replyText = getArg("--reply");
  const project = getArg("--project") ?? (event.project_key as string | null);
  const userId = event.user_id ? Number(event.user_id) : null;

  reloadPolicy();
  const raw = JSON.parse(readFileSync(env.policyPath, "utf8")) as {
    examples: Array<{
      text: string;
      action: ClassifyAction;
      projectHint?: string | null;
      reaction?: string | null;
      replyText?: string | null;
    }>;
  };

  const example = {
    text,
    action,
    ...(action === "answer"
      ? { projectHint: project ?? policy.defaultProject }
      : {}),
    ...(action === "react" ? { reaction } : {}),
    ...(action === "reply" ? { replyText: replyText ?? "Got it" } : {}),
  };

  const existingIdx = raw.examples.findIndex(
    (ex) => ex.text.trim().toLowerCase() === text.toLowerCase(),
  );
  if (existingIdx >= 0) {
    raw.examples[existingIdx] = example;
    console.log(`Updated policy example at index ${existingIdx}`);
  } else {
    raw.examples.push(example);
    console.log(`Appended policy example (total=${raw.examples.length})`);
  }

  writeFileSync(env.policyPath, `${JSON.stringify(raw, null, 2)}\n`, "utf8");

  if (userId && replyText) {
    await addStyleExample(userId, text, replyText);
    console.log(`Saved Neon style sample for user_id=${userId}`);
  }

  console.log(JSON.stringify(example, null, 2));
  await closeSql();
}

main().catch(async (err) => {
  console.error(err);
  await closeSql();
  process.exit(1);
});

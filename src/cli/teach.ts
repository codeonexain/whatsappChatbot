import { readFileSync, writeFileSync } from "node:fs";
import { env, policy, reloadPolicy, type ClassifyAction } from "../config.js";
import { getEventById } from "../db/log.js";

function usage(): never {
  console.log(`Usage:
  npm run teach -- --id <eventId> --action <answer|react|ignore> [--reaction 👍] [--project <key>]

Loads the inbound text from a logged event and appends/updates an example in config/policy.json.`);
  process.exit(1);
}

function getArg(name: string): string | undefined {
  const idx = process.argv.indexOf(name);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

function main(): void {
  const idRaw = getArg("--id");
  const actionRaw = getArg("--action");
  if (!idRaw || !actionRaw) usage();

  const id = Number.parseInt(idRaw, 10);
  if (!Number.isFinite(id)) {
    console.error("Invalid --id");
    process.exit(1);
  }

  const action = actionRaw as ClassifyAction;
  if (action !== "answer" && action !== "react" && action !== "ignore") {
    console.error("--action must be answer | react | ignore");
    process.exit(1);
  }

  const event = getEventById(id);
  if (!event) {
    console.error(`Event ${id} not found in ${env.dbPath}`);
    process.exit(1);
  }

  const text = String(event.inbound_text ?? "").trim();
  if (!text) {
    console.error(`Event ${id} has empty inbound_text`);
    process.exit(1);
  }

  const reaction = getArg("--reaction") ?? policy.style.defaultReaction;
  const project = getArg("--project") ?? (event.project_key as string | null);

  reloadPolicy();
  const raw = JSON.parse(readFileSync(env.policyPath, "utf8")) as {
    examples: Array<{
      text: string;
      action: ClassifyAction;
      projectHint?: string | null;
      reaction?: string | null;
    }>;
  };

  const example = {
    text,
    action,
    ...(action === "answer"
      ? { projectHint: project ?? policy.defaultProject }
      : {}),
    ...(action === "react" ? { reaction } : {}),
  };

  const existingIdx = raw.examples.findIndex(
    (ex) => ex.text.trim().toLowerCase() === text.toLowerCase(),
  );
  if (existingIdx >= 0) {
    raw.examples[existingIdx] = example;
    console.log(`Updated example at index ${existingIdx}`);
  } else {
    raw.examples.push(example);
    console.log(`Appended example (total=${raw.examples.length})`);
  }

  writeFileSync(env.policyPath, `${JSON.stringify(raw, null, 2)}\n`, "utf8");
  console.log(`Wrote ${env.policyPath}`);
  console.log(JSON.stringify(example, null, 2));
}

main();

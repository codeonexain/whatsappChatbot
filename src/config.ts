import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const ExampleSchema = z.object({
  text: z.string(),
  action: z.enum(["answer", "react", "reply", "ignore"]),
  projectHint: z.string().nullable().optional(),
  reaction: z.string().nullable().optional(),
  replyText: z.string().nullable().optional(),
});

const ReactionRuleSchema = z.object({
  patterns: z.array(z.string()),
  reaction: z.string(),
});

const ShortReplyRuleSchema = z.object({
  patterns: z.array(z.string()),
  replies: z.array(z.string()),
});

const PolicySchema = z.object({
  managerJid: z.string().min(3),
  managerJids: z.array(z.string()).default([]),
  allowGroups: z.boolean().default(false),
  defaultProject: z.string(),
  projects: z.record(
    z.string(),
    z.object({
      cwd: z.string(),
      aliases: z.array(z.string()).default([]),
    }),
  ),
  style: z.object({
    tone: z.string(),
    maxReplyChars: z.number().int().positive(),
    defaultReaction: z.string(),
    ackReaction: z.string(),
    reactDelayMsMin: z.number().int().nonnegative().optional(),
    reactDelayMsMax: z.number().int().nonnegative().optional(),
    shortReplyDelayMsMin: z.number().int().nonnegative().optional(),
    shortReplyDelayMsMax: z.number().int().nonnegative().optional(),
    /** Wait this long after the first message in a burst to collect follow-ups. */
    batchWaitMs: z.number().int().nonnegative().default(120_000),
    humanDelayMsMin: z.number().int().nonnegative(),
    humanDelayMsMax: z.number().int().nonnegative(),
  }),
  reactPatterns: z.array(z.string()).default([]),
  reactRules: z.array(ReactionRuleSchema).default([]),
  shortReplyPatterns: z.array(z.string()).default([]),
  shortReplyRules: z.array(ShortReplyRuleSchema).default([]),
  ignorePatterns: z.array(z.string()).default([]),
  examples: z.array(ExampleSchema).default([]),
});

export type Policy = z.infer<typeof PolicySchema>;
export type PolicyExample = z.infer<typeof ExampleSchema>;
export type ClassifyAction = "answer" | "react" | "reply" | "ignore";

function loadPolicy(): Policy {
  const policyPath = path.join(rootDir, "config", "policy.json");
  const raw = JSON.parse(readFileSync(policyPath, "utf8"));
  const policy = PolicySchema.parse(raw);
  if (!policy.projects[policy.defaultProject]) {
    throw new Error(
      `defaultProject "${policy.defaultProject}" is missing from policy.projects`,
    );
  }
  return policy;
}

function envInt(name: string, fallback: number): number {
  const v = process.env[name];
  if (!v) return fallback;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

export const policy = loadPolicy();

export const env = {
  rootDir,
  cursorApiKey: process.env.CURSOR_API_KEY ?? "",
  cursorModel: process.env.CURSOR_MODEL ?? "composer-2.5",
  cursorTimeoutMs: envInt("CURSOR_TIMEOUT_MS", 180_000),
  classifierApiKey: process.env.CLASSIFIER_API_KEY ?? "",
  classifierBaseUrl: (process.env.CLASSIFIER_BASE_URL ?? "https://api.openai.com/v1").replace(
    /\/$/,
    "",
  ),
  classifierModel: process.env.CLASSIFIER_MODEL ?? "gpt-4o-mini",
  replyDelayMsMin: envInt(
    "REPLY_DELAY_MS_MIN",
    policy.style.humanDelayMsMin,
  ),
  replyDelayMsMax: envInt(
    "REPLY_DELAY_MS_MAX",
    policy.style.humanDelayMsMax,
  ),
  dataDir: path.join(rootDir, "data"),
  authDir: path.join(rootDir, "data", "auth"),
  dbPath: path.join(rootDir, "data", "bot-store.json"),
  policyPath: path.join(rootDir, "config", "policy.json"),
  databaseUrl: process.env.DATABASE_URL ?? "",
};

export function assertRuntimeEnv(): void {
  if (!env.databaseUrl) {
    console.warn("[config] DATABASE_URL missing — Neon Postgres is required.");
  }
  if (!env.cursorApiKey) {
    console.warn(
      "[config] CURSOR_API_KEY missing — answer actions will fail until set.",
    );
  }
  if (!env.classifierApiKey) {
    console.warn(
      "[config] CLASSIFIER_API_KEY missing — classifier falls back to rules only.",
    );
  }
  if (policy.managerJid.includes("XXXXXXXXX")) {
    console.warn(
      "[config] Set a real managerJid in config/policy.json before going live.",
    );
  }
}

export function reloadPolicy(): Policy {
  const next = loadPolicy();
  Object.assign(policy, next);
  return policy;
}

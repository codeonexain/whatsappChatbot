import { policy } from "../config.js";
import { migrate } from "./neon.js";
import { seedDefaultStyles } from "./style.js";
import { upsertUser } from "./users.js";

function digitsFromJid(jid: string): string {
  return jid.replace(/\D/g, "");
}

export async function initDb(): Promise<void> {
  console.log("[db] migrating Neon schema…");
  await migrate();

  const phones = new Set<string>();
  phones.add(digitsFromJid(policy.managerJid));
  for (const jid of policy.managerJids ?? []) {
    phones.add(digitsFromJid(jid));
  }

  for (const phone of phones) {
    if (phone.length < 10) continue;
    const name = phone.endsWith("3389746") || phone.endsWith("1442389")
      ? "Alfred"
      : `User ${phone.slice(-4)}`;
    const user = await upsertUser({
      name,
      phoneDigits: phone,
      tone: policy.style.tone,
    });
    await seedDefaultStyles(user.id);
    console.log(`[db] seeded user ${user.name} (${user.phoneDigits}) id=${user.id}`);
  }

  console.log("[db] ready");
}

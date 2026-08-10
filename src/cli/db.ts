import { initDb } from "../db/init.js";
import { closeSql } from "../db/neon.js";
import { upsertUser } from "../db/users.js";
import { addStyleExample } from "../db/style.js";

function getArg(name: string): string | undefined {
  const idx = process.argv.indexOf(name);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

async function main(): Promise<void> {
  await initDb();

  const phone = getArg("--phone");
  const name = getArg("--name");
  if (phone && name) {
    const user = await upsertUser({
      name,
      phoneDigits: phone,
      tone: getArg("--tone"),
    });
    console.log(`Upserted user id=${user.id} ${user.name} ${user.phoneDigits}`);

    // optional first style sample
    const their = getArg("--their");
    const mine = getArg("--reply");
    if (their && mine) {
      await addStyleExample(user.id, their, mine);
      console.log("Added style example");
    }
  }

  await closeSql();
}

main().catch(async (err) => {
  console.error(err);
  await closeSql();
  process.exit(1);
});

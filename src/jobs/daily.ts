import { getDb } from "@/db";
import { factReaderFromEnv } from "@/lib/hotel-facts";
import { instagramFromEnv } from "@/lib/instagram";
import { outboxMailer } from "@/server/email";
import { readDueFactSheets } from "@/server/hotel-facts";
import { deleteOldTexts, refreshInstagramTokens } from "@/server/instagram";
import { runDueToday } from "@/server/monthly-checks";

// Does what's due today for the hotels' monthly check: from the 1st to the
// 7th it sends the lists that haven't gone out, from the 8th it bills last
// month if that isn't done. Then it reads the hotels' websites again whose
// fact sheets are over 30 days old (CRE-22). For creators' Instagram
// assistants, it deletes followers' messages older than 30 days, keeping the
// counts, and renews Instagram tokens before they run out. Safe to run more
// than once a day; meant for a scheduler, once a day, against the database
// at DATABASE_URL. The laptop database can't be shared with a running app,
// so on a laptop the Billing page's button does the monthly check instead,
// and the hotel page's button reads a website again.
if (!process.env.DATABASE_URL) {
  console.error("Set DATABASE_URL. On a laptop, use the Billing page's button instead.");
  process.exit(1);
}
const baseUrl = process.env.PUBLIC_BASE_URL;
if (!baseUrl) {
  console.error("Set PUBLIC_BASE_URL: the hotels' links start with it.");
  process.exit(1);
}

const db = await getDb();
const { month, sent, problems, billed } = await runDueToday(db, outboxMailer(db), baseUrl);
console.log(`${month}: ${sent} lists sent${billed ? ", billed" : ""}.`);
for (const problem of problems) console.error(problem);

// A website that can't be read is printed, and doesn't fail the run.
const reader = factReaderFromEnv();
if (!reader) {
  console.warn("ANTHROPIC_API_KEY isn't set, so no hotel websites were read.");
} else {
  try {
    const facts = await readDueFactSheets(db, reader);
    console.log(`${facts.read} fact sheets read.`);
    for (const problem of facts.problems) console.warn(`Fact sheet of ${problem}`);
  } catch (error) {
    console.warn(`Fact sheets weren't read: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// Instagram: the 30-day clean-up always runs. A token Instagram won't renew
// is printed and shown on the creator's page; it doesn't fail the run either.
const deleted = await deleteOldTexts(db);
console.log(`Instagram: ${deleted.messages} followers' messages deleted after 30 days.`);
const instagram = instagramFromEnv();
if (instagram) {
  const renewed = await refreshInstagramTokens(db, instagram);
  console.log(`Instagram: ${renewed.refreshed} connections renewed.`);
  for (const problem of renewed.problems) console.warn(`Instagram connection of ${problem}`);
}

process.exit(problems.length > 0 ? 1 : 0);

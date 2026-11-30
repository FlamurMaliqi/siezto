import { getDb } from "@/db";
import { instagramFromEnv } from "@/lib/instagram";
import { outboxMailer } from "@/server/email";
import { deleteOldTexts, refreshInstagramTokens } from "@/server/instagram";
import { runDueToday } from "@/server/monthly-checks";

// Does what's due today for the hotels' monthly check: from the 1st to the
// 7th it sends the lists that haven't gone out, from the 8th it bills last
// month if that isn't done. Safe to run more than once a day; meant for a
// scheduler, once a day, against the database at DATABASE_URL. The laptop
// database can't be shared with a running app, so on a laptop the Billing
// page's button does this instead.
//
// Then, for creators' Instagram assistants: it deletes followers' messages
// older than 30 days, keeping the counts, and renews Instagram tokens
// before they run out.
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

const deleted = await deleteOldTexts(db);
console.log(`Instagram: ${deleted.messages} old messages' texts deleted.`);
const instagram = instagramFromEnv();
const renewed = instagram ? await refreshInstagramTokens(db, instagram) : { refreshed: 0, problems: [] };
if (instagram) console.log(`Instagram: ${renewed.refreshed} connections renewed.`);
for (const problem of renewed.problems) console.error(problem);

process.exit(problems.length + renewed.problems.length > 0 ? 1 : 0);

import { getDb } from "@/db";
import { mailboxFromEnv, readerFromEnv } from "@/lib/email-copies";
import { fetchEmails } from "@/server/email-copies";

// Fetches the booking emails hotels copied since the last fetch, in case the
// webhook missed some or the site isn't online yet, and reads every email not
// read yet. Meant to run often, against the database at DATABASE_URL. The
// laptop database can't be shared with a running app, so on a laptop the
// hotel page's button does this instead.
if (!process.env.DATABASE_URL) {
  console.error("Set DATABASE_URL. On a laptop, use the hotel page's button instead.");
  process.exit(1);
}
const mailbox = mailboxFromEnv();
if (!mailbox) {
  console.error("Set POSTMARK_INBOUND_ADDRESS and POSTMARK_SERVER_TOKEN (see .env.example).");
  process.exit(1);
}
const reader = readerFromEnv();
if (!reader) console.warn("ANTHROPIC_API_KEY isn't set, so the emails are kept but not read.");

try {
  const { fetched, read, failed } = await fetchEmails(await getDb(), mailbox, reader);
  console.log(`${fetched} new emails fetched, ${read} read, ${failed} to read again later.`);
  process.exit(failed > 0 ? 1 : 0);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

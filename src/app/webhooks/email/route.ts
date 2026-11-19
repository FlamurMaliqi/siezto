import { getDb } from "@/db";
import { MailboxError, mailboxFromEnv, readerFromEnv } from "@/lib/email-copies";
import { readEmail, takeInEmail } from "@/server/email-copies";

// Where the email service posts each booking email a hotel copied to its
// address. It's public, like the booking systems' webhooks: the email service
// proves itself with the password in the webhook address instead of the
// admin password. Anything but a 200 answer makes it send the email again.
export async function POST(request: Request) {
  const mailbox = mailboxFromEnv();
  if (!mailbox) return text("Email copies aren't set up here.", 404);

  let email;
  try {
    email = await mailbox.readWebhook(request);
  } catch (error) {
    if (error instanceof MailboxError) return text(error.message, 400);
    throw error;
  }
  if (!email) return text("The password is wrong.", 401);

  const db = await getDb();
  const id = await takeInEmail(db, email);
  const reader = readerFromEnv();
  if (id && reader) {
    // The email is kept, so a reading that fails is tried again by the next fetch.
    try {
      await readEmail(db, reader, id);
    } catch (error) {
      console.error(`Reading email ${id} failed:`, error);
    }
  }
  return text("Taken in.", 200);
}

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
}

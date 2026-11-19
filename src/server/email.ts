import { desc } from "drizzle-orm";
import type { Db } from "@/db";
import { outboxEmails } from "@/db/schema";

// An email from Creator Links, as plain text.
export type Email = { to: string; subject: string; text: string };

// What sends Creator Links' emails. Everything else only calls send(), so a
// real email service can take over without changing the rest.
export type Mailer = {
  send(email: Email): Promise<void>;
};

// For now nothing really goes out: each email waits in the outbox, which the
// admin's Outbox page shows. A real email service comes later as another
// Mailer (the email copies work in CRE-10 is picking one).
export function outboxMailer(db: Db): Mailer {
  return {
    async send(email) {
      await db.insert(outboxEmails).values(email);
    },
  };
}

export async function listOutbox(db: Db) {
  return db.select().from(outboxEmails).orderBy(desc(outboxEmails.createdAt));
}

import { connection } from "next/server";
import { getDb } from "@/db";
import { listOutbox } from "@/server/email";

const timeFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

export default async function OutboxPage() {
  await connection();
  const emails = await listOutbox(await getDb());

  return (
    <main>
      <h1>Outbox</h1>
      <p className="note">
        The emails Creator Links sent. For now none really go out, since no email service is set up yet: they wait
        here. To send one, copy it into an email by hand.
      </p>
      {emails.length === 0 ? (
        <p>No emails yet.</p>
      ) : (
        emails.map((email) => (
          <details key={email.id}>
            <summary>
              {timeFormat.format(email.createdAt)} UTC · to {email.to} · {email.subject}
            </summary>
            <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit" }}>{email.text}</pre>
          </details>
        ))
      )}
    </main>
  );
}

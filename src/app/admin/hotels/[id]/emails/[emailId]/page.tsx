import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db";
import { htmlToText } from "@/lib/email-copies/html-to-text";
import { getEmail } from "@/server/email-copies";
import { getHotel } from "@/server/hotels";
import { markEmailCheckedAction } from "../../../../actions";
import { ErrorNote } from "../../../../error-note";
import { outcomeLabels } from "../outcome-labels";

const timeFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

const readingLabels = {
  kind: "Kind",
  reference: "Booking reference",
  checkIn: "Check-in",
  checkOut: "Check-out",
  currency: "Currency",
  roomPrice: "Room price",
  extrasPrice: "Extras",
  code: "Code",
  sure: "Sure",
  doubts: "Doubts",
};

// One copied booking email as received, what the AI read in it, and what came of it.
export default async function EmailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; emailId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const [{ id, emailId }, { error }] = await Promise.all([params, searchParams]);
  const db = await getDb();
  const hotel = await getHotel(db, id);
  const email = hotel && (await getEmail(db, hotel.id, emailId));
  if (!hotel || !email) notFound();
  const reading = email.reading;

  return (
    <main>
      <p className="note">
        <Link href={`/admin/hotels/${hotel.id}`}>← {hotel.name}</Link>
      </p>
      <h1>{email.subject || "(no subject)"}</h1>
      <p className="note">
        From {email.fromAddress} to {email.toAddress} · sent {email.sentAt || "(no date)"} · received{" "}
        {timeFormat.format(email.receivedAt)} UTC
      </p>
      <ErrorNote message={error} />
      <p>
        <strong>{outcomeLabels[email.outcome]}</strong>
        {email.note && `: ${email.note}`}
        {email.bookingReference && ` Booking ${email.bookingReference}.`}
        {email.checkedAt && ` Checked by hand on ${timeFormat.format(email.checkedAt)} UTC.`}
      </p>
      {email.outcome === "check" && !email.checkedAt && (
        <>
          <p className="note">
            If it&apos;s a booking with a creator&apos;s code, add it on the hotel&apos;s page. Then mark the email as checked.
          </p>
          <form action={markEmailCheckedAction.bind(null, hotel.id, email.id)}>
            <button>Mark as checked</button>
          </form>
        </>
      )}

      {reading && (
        <>
          <h2>What the AI read</h2>
          <div className="table-wrap">
            <table>
              <tbody>
                {Object.entries(readingLabels).map(([field, label]) => (
                  <tr key={field}>
                    <th>{label}</th>
                    <td className="wrap">{String(reading[field as keyof typeof reading] ?? "–")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2>The email</h2>
      <p className="note">{email.htmlBody ? "As the AI read it, turned from HTML into text." : "As received."}</p>
      <pre className="email-text">{email.htmlBody ? htmlToText(email.htmlBody) : email.textBody}</pre>
      {email.htmlBody && (
        <details>
          <summary>The HTML as received</summary>
          <pre className="email-text">{email.htmlBody}</pre>
        </details>
      )}
      {email.htmlBody && email.textBody && (
        <details>
          <summary>The plain text as received</summary>
          <pre className="email-text">{email.textBody}</pre>
        </details>
      )}
    </main>
  );
}

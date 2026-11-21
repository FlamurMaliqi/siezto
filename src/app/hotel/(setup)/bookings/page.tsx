import Link from "next/link";
import { connection } from "next/server";
import { ErrorNote } from "@/app/admin/error-note";
import { mailboxFromEnv } from "@/lib/email-copies";
import { bookingsStep } from "@/server/hotel-setup";
import { requireHotel } from "../../session";
import { StepHeading } from "../steps";

// Step 2: only the steps for the hotel's booking system.
const dayFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });

export default async function BookingsStep({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const [{ error }, { db, hotel }] = await Promise.all([searchParams, requireHotel()]);
  const step = await bookingsStep(db, hotel, mailboxFromEnv());
  const system = step.label ?? "your booking system";
  const System = step.label ?? "Your booking system";
  const codesByHand = (
    <p className="note">
      Each creator gets their own code. {System} can&apos;t take codes from us, so you make each one there yourself,
      with {hotel.discountPercent}% off. We tell you each code when a creator joins.
    </p>
  );

  return (
    <main>
      <StepHeading number={2} />
      <ErrorNote message={error} />

      {step.kind === "connected" && (
        <>
          <p className="done">Connected to {step.connectedTo}.</p>
          <p>Bookings made with a creator&apos;s code now come in by themselves.</p>
          {step.codesByHand && codesByHand}
        </>
      )}

      {step.kind === "paste-key" && (
        <>
          <p>Connect {system} once, and bookings made with a creator&apos;s code come in by themselves.</p>
          <ol className="how">
            <li>{step.instructions}</li>
            <li>Paste it here and click Connect.</li>
          </ol>
          <form method="post" action="/hotel/bookings/connect" className="form">
            {step.fields.map((field) => (
              <label key={field.name}>
                {field.label.charAt(0).toUpperCase() + field.label.slice(1)}
                <input name={field.name} type="password" autoComplete="off" required />
              </label>
            ))}
            <button className="primary">Connect {system}</button>
          </form>
          {step.codesByHand && codesByHand}
        </>
      )}

      {step.kind === "approve" && (
        <>
          <p>
            Click Connect, then approve Creator Links in {system}. You come back here after, and bookings made with a
            creator&apos;s code then come in by themselves.
          </p>
          <form method="post" action="/hotel/bookings/connect">
            <button className="primary">Connect {system}</button>
          </form>
        </>
      )}

      {step.kind === "not-ready" && (
        <p>We&apos;re still setting up {system} on our side. We&apos;ll tell you when you can connect.</p>
      )}

      {step.kind === "email-copies" && (
        <>
          <p>{System} can send a copy of each booking email to another address. Add this address once:</p>
          {step.address ? (
            <p className="copy-box">
              <code>{step.address}</code>
            </p>
          ) : (
            <p className="note">Your address isn&apos;t ready yet. We&apos;ll send it to you.</p>
          )}
          <p>{step.copyTo ?? "Add it where your booking system sends a copy of each booking email."}</p>
          <p className="note">
            Can&apos;t find the setting? Ask {system}&apos;s support: &quot;Please send a copy of every booking email to
            this address.&quot;
          </p>
          <h2>First email</h2>
          {step.firstEmailAt ? (
            <p className="done">The first email arrived on {dayFormat.format(step.firstEmailAt)}. It works.</p>
          ) : (
            <p>Not yet. Once you&apos;ve added the address, the next booking email shows up here.</p>
          )}
          {codesByHand}
        </>
      )}

      {step.kind === "by-hand" && (
        <>
          <p>
            We can&apos;t connect to {system} yet. For now, send us each booking made with a creator&apos;s code, and
            we add it by hand.
          </p>
          <h2>Your booking page</h2>
          <p className="copy-box">
            <code>{step.bookingPage}</code>
          </p>
          <p className="note">
            {step.fillsInCode
              ? "Each creator's link opens it with their code filled in, where it says {code}."
              : "Guests type the creator's code on your booking page."}
          </p>
          {codesByHand}
        </>
      )}

      <Link href="/hotel/check" className="button primary">
        Next
      </Link>
    </main>
  );
}

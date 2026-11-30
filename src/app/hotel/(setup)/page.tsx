import Link from "next/link";
import { connection } from "next/server";
import { mailboxFromEnv } from "@/lib/email-copies";
import { type BookingsStep, bookingsStep, systemLabel } from "@/server/hotel-setup";
import { requireHotel } from "../session";
import { steps } from "./steps";

// The setup's start page: the four steps and where each one stands.
export default async function SetupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const [{ done }, { db, hotel }] = await Promise.all([searchParams, requireHotel()]);
  const bookings = await bookingsStep(db, hotel, mailboxFromEnv());
  const label = systemLabel(hotel);

  // Each step's line, and whether the hotel has done its part. The perk
  // page is a choice either way, so its line stays plain.
  const rows = [
    hotel.website
      ? { text: `${hotel.website} · ${label ?? "booking system not on our list"}`, done: true }
      : { text: "Not done yet", done: false },
    hotel.website ? bookingsStatus(bookings) : { text: "After step 1", done: false },
    hotel.checkEmail ? { text: `Goes to ${hotel.checkEmail}`, done: true } : { text: "Not done yet", done: false },
    { text: hotel.perkPage ? "On" : "Off", done: false },
  ];
  const next = steps.slice(0, 3).find((_, index) => !rows[index].done) ?? steps[3];

  return (
    <main>
      <h1>Set up Creator Links</h1>
      {done ? (
        <p className="done">That&apos;s it: you&apos;re set up. You can change any step here at any time.</p>
      ) : (
        <p>Four short steps, about 10 minutes in all. You can stop and come back at any time.</p>
      )}
      <ol className="steps">
        {steps.map((step, index) => (
          <li key={step.path}>
            <Link href={step.path}>{step.title}</Link>
            <span className={rows[index].done ? "done" : "note"}>{rows[index].text}</span>
          </li>
        ))}
      </ol>
      {!done && (
        <Link href={next.path} className="button primary">
          {hotel.website ? "Continue" : "Start"}
        </Link>
      )}

      {/* Not a setup step: an extra page the hotel can look at any time (CRE-22). */}
      <h2>Optional</h2>
      <div className="card">
        <p>
          <Link href="/hotel/facts">Your hotel&apos;s facts</Link>
        </p>
        <p className="note">
          Followers ask creators about breakfast, pets or parking. We answer from facts we read on your website: check
          that they&apos;re right.
        </p>
      </div>
    </main>
  );
}

function bookingsStatus(step: BookingsStep): { text: string; done: boolean } {
  switch (step.kind) {
    case "connected":
      return { text: "Connected", done: true };
    case "paste-key":
    case "approve":
      return { text: "Not connected yet", done: false };
    case "not-ready":
      return { text: "We're still setting this up", done: true };
    case "email-copies":
      return step.firstEmailAt
        ? { text: "The first booking email arrived", done: true }
        : { text: "Waiting for the first booking email", done: false };
    case "by-hand":
      return { text: "You send us bookings by hand for now", done: true };
  }
}

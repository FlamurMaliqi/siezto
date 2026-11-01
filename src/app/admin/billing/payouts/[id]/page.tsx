import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db";
import { formatMonth } from "@/lib/commission";
import { formatBps, formatCents } from "@/lib/money";
import { getPayout } from "@/server/billing";

const dayFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });

// A payout as a page to pay it from, and to send to the creator.
export default async function PayoutPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const payout = await getPayout(await getDb(), id);
  if (!payout) notFound();

  return (
    <main>
      <p className="note no-print">
        <Link href="/admin/billing">← Billing</Link>
      </p>
      <h1>Payout to {payout.creatorName}</h1>
      <p>
        From Creator Links, on {dayFormat.format(payout.createdAt)}: your share of the commission on stays booked with your
        codes, approved by the end of {formatMonth(payout.month)}.
      </p>
      <p>
        Paid to: {payout.payoutDetails ?? <Link href="/admin/creators">add the payout details first</Link>}
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Hotel</th>
              <th>Stay</th>
              <th>Room price</th>
              <th>Your share</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {payout.lines.map((line) => (
              <tr key={line.bookingId}>
                <td>{line.hotelName}</td>
                <td>
                  {line.checkIn} → {line.checkOut}
                </td>
                <td>{formatCents(line.roomCents, payout.currency)}</td>
                <td>{formatBps(line.creatorBps)}</td>
                <td>{formatCents(line.creatorCents, payout.currency)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={4}>Total</th>
              <th>{formatCents(payout.totalCents, payout.currency)}</th>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="note">{payout.paidAt ? `Paid on ${dayFormat.format(payout.paidAt)}.` : "Not paid yet."}</p>
    </main>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db";
import { formatMonth } from "@/lib/commission";
import { formatBps, formatCents } from "@/lib/money";
import { getInvoice } from "@/server/billing";

const dayFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });

// An invoice as a page to print or send to the hotel.
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const invoice = await getInvoice(await getDb(), id);
  if (!invoice) notFound();

  return (
    <main>
      <p className="note no-print">
        <Link href="/admin/billing">← Billing</Link>
      </p>
      <h1>Invoice {invoice.number}</h1>
      <p>
        To {invoice.hotelName}, from Creator Links, on {dayFormat.format(invoice.createdAt)}: the commission on stays booked
        with creators&apos; codes, approved by the end of {formatMonth(invoice.month)}.
      </p>
      <p className="note">
        The commission is on the room price only, never on extras. A stay counts 14 days after its check-out, unless it was
        cancelled or a no-show.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Booking</th>
              <th>Stay</th>
              <th>Creator</th>
              <th>Room price</th>
              <th>Commission</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {invoice.lines.map((line) => (
              <tr key={line.bookingId}>
                <td>{line.reference}</td>
                <td>
                  {line.checkIn} → {line.checkOut}
                </td>
                <td>{line.creatorName}</td>
                <td>{formatCents(line.roomCents, invoice.currency)}</td>
                <td>{formatBps(line.commissionBps)}</td>
                <td>{formatCents(line.commissionCents, invoice.currency)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={5}>Total</th>
              <th>{formatCents(invoice.totalCents, invoice.currency)}</th>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="note">{invoice.paidAt ? `Paid on ${dayFormat.format(invoice.paidAt)}.` : "Not paid yet."}</p>
    </main>
  );
}

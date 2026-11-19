import Link from "next/link";
import { connection } from "next/server";
import { getDb } from "@/db";
import { billingDay, formatDay, formatMonth, markingDeadline, monthBefore, today } from "@/lib/commission";
import { formatCents } from "@/lib/money";
import { listBilledMonths, listInvoices, listPayouts } from "@/server/billing";
import { listHotels } from "@/server/hotels";
import { listChecks } from "@/server/monthly-checks";
import { billMonthAction, markInvoicePaidAction, markPayoutPaidAction, runDueTodayAction } from "../actions";
import { ErrorNote } from "../error-note";

const dayFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const { error } = await searchParams;
  const db = await getDb();
  const [months, invoices, payouts, checks, hotels] = await Promise.all([
    listBilledMonths(db),
    listInvoices(db),
    listPayouts(db),
    listChecks(db),
    listHotels(db),
  ]);
  const onDay = today();
  const lastMonth = monthBefore(onDay);
  const billed = new Set(months.map((month) => month.month));
  const withoutCheckEmail = hotels.filter((hotel) => !hotel.checkEmail);

  // Where a hotel's check stands.
  const checkStatus = (month: string) =>
    billed.has(month)
      ? "Billed"
      : onDay <= markingDeadline(month)
        ? `Open until ${formatDay(markingDeadline(month))}`
        : `Closed, to bill on ${formatDay(billingDay(month))}`;

  return (
    <main>
      <h1>Billing</h1>
      <p className="note">
        A booking&apos;s commission is approved 14 days after its check-out, unless it was cancelled or a no-show. Once a
        month is over, billing it makes one invoice per hotel and one payout per creator, for every commission approved by
        then. For now the money moves by hand: send each invoice, pay each payout, then mark it paid.
      </p>
      <ErrorNote message={error} />

      <form action={billMonthAction} className="form">
        <label>
          Month
          <input name="month" type="month" defaultValue={lastMonth} max={lastMonth} required />
        </label>
        <button>Bill this month</button>
      </form>
      {months.length > 0 && (
        <p className="note">Billed so far: {months.map((billed) => formatMonth(billed.month)).join(", ")}.</p>
      )}

      <h2>Hotels&apos; monthly check</h2>
      <p className="note">
        On the 1st, each hotel with a check email gets a link to its creator bookings on last month&apos;s bill. Until
        the 7th, it marks the ones that were cancelled or where the guest didn&apos;t come; anything not marked counts
        as a stay. On the 8th, last month is billed without the marked ones. Once the site is online, a scheduler runs{" "}
        <code>npm run daily</code> each day for this. The button does the same now. Emails wait in the{" "}
        <Link href="/admin/outbox">Outbox</Link>.
      </p>
      <form action={runDueTodayAction}>
        <button>Do what&apos;s due today</button>
      </form>
      {withoutCheckEmail.length > 0 && (
        <p className="note">
          No check email, so billed without a check:{" "}
          {withoutCheckEmail.map((hotel, index) => (
            <span key={hotel.id}>
              {index > 0 && ", "}
              <Link href={`/admin/hotels/${hotel.id}`}>{hotel.name}</Link>
            </span>
          ))}
          .
        </p>
      )}
      {checks.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Bill for</th>
                <th>Hotel</th>
                <th>List</th>
                <th>Bookings</th>
                <th>Marked</th>
                <th>Check</th>
              </tr>
            </thead>
            <tbody>
              {checks.map((check) => (
                <tr key={check.id}>
                  <td>{formatMonth(check.month)}</td>
                  <td>
                    <Link href={`/admin/hotels/${check.hotelId}`}>{check.hotelName}</Link>
                  </td>
                  <td>
                    {check.sentAt
                      ? `Sent ${dayFormat.format(check.sentAt)} to ${check.sentTo}`
                      : check.bookingCount === 0
                        ? "Nothing to check"
                        : "Not sent yet"}
                    {check.bookingCount > 0 && (
                      <span className="note">
                        {" "}
                        · <Link href={`/check/${check.token}`}>open</Link>
                      </span>
                    )}
                  </td>
                  <td>{check.bookingCount}</td>
                  <td>{check.markedCount}</td>
                  <td>{checkStatus(check.month)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Invoices to hotels</h2>
      {invoices.length === 0 ? (
        <p>No invoices yet.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Month</th>
                <th>Hotel</th>
                <th>Total</th>
                <th>Paid</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((invoice) => (
                <tr key={invoice.id}>
                  <td>
                    <Link href={`/admin/billing/invoices/${invoice.id}`}>{invoice.number}</Link>
                  </td>
                  <td>{formatMonth(invoice.month)}</td>
                  <td>{invoice.hotelName}</td>
                  <td>{formatCents(invoice.totalCents, invoice.currency)}</td>
                  <td>
                    {invoice.paidAt ? (
                      dayFormat.format(invoice.paidAt)
                    ) : (
                      <form action={markInvoicePaidAction.bind(null, invoice.id)}>
                        <button>Mark paid</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Payouts to creators</h2>
      {payouts.length === 0 ? (
        <p>No payouts yet.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Creator</th>
                <th>Month</th>
                <th>Total</th>
                <th>Paid</th>
              </tr>
            </thead>
            <tbody>
              {payouts.map((payout) => (
                <tr key={payout.id}>
                  <td>
                    <Link href={`/admin/billing/payouts/${payout.id}`}>{payout.creatorName}</Link>
                    {!payout.hasPayoutDetails && (
                      <span className="note">
                        {" "}
                        · <Link href="/admin/creators">payout details missing</Link>
                      </span>
                    )}
                  </td>
                  <td>{formatMonth(payout.month)}</td>
                  <td>{formatCents(payout.totalCents, payout.currency)}</td>
                  <td>
                    {payout.paidAt ? (
                      dayFormat.format(payout.paidAt)
                    ) : (
                      <form action={markPayoutPaidAction.bind(null, payout.id)}>
                        <button>Mark paid</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

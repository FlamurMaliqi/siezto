import Link from "next/link";
import { connection } from "next/server";
import { getDb } from "@/db";
import { formatMonth, monthBefore, today } from "@/lib/commission";
import { formatCents } from "@/lib/money";
import { listBilledMonths, listInvoices, listPayouts } from "@/server/billing";
import { billMonthAction, markInvoicePaidAction, markPayoutPaidAction } from "../actions";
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
  const [months, invoices, payouts] = await Promise.all([listBilledMonths(db), listInvoices(db), listPayouts(db)]);
  const lastMonth = monthBefore(today());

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

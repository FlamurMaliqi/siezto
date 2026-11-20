import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ErrorNote } from "@/app/admin/error-note";
import { getDb } from "@/db";
import type { CheckMark } from "@/db/schema";
import { formatDay, formatMonth } from "@/lib/commission";
import { formatCents } from "@/lib/money";
import { getCheck } from "@/server/monthly-checks";

// The hotel's monthly check: the page its email links to. No login: the
// secret in the link opens this hotel's list for this month, and nothing else.

export const metadata: Metadata = {
  title: "Your creator bookings",
  referrer: "no-referrer",
};

const markLabels: Record<CheckMark, string> = {
  cancelled: "Cancelled",
  no_show: "The guest didn't come",
};

const stayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const formatStayDay = (date: string) => stayFormat.format(new Date(`${date}T00:00:00Z`));

export default async function CheckPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const [{ token }, { error }] = await Promise.all([params, searchParams]);
  const check = await getCheck(await getDb(), token);
  if (!check) notFound();
  const month = formatMonth(check.month);
  const deadline = formatDay(check.deadline);

  return (
    <main className="page">
      <h1>
        {check.hotelName}: creator bookings for {month}
      </h1>
      {!check.open ? (
        <p>This check closed on {deadline}. Bookings that weren&apos;t marked counted as stays.</p>
      ) : (
        <>
          <p>
            These bookings were made with a creator&apos;s code and go on your bill for {month}. If one was cancelled or
            the guest didn&apos;t come, mark it by {deadline}: a marked booking costs you nothing. Everything you
            don&apos;t mark counts as a stay, so if everything is right, you don&apos;t need to do anything.
          </p>
          <ErrorNote message={error} />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Stay</th>
                  <th>Room price</th>
                  <th>Code</th>
                  <th>What happened</th>
                </tr>
              </thead>
              <tbody>
                {check.bookings.map((booking) => (
                  <tr key={booking.id} id={`booking-${booking.id}`}>
                    <td>{booking.reference}</td>
                    <td>
                      {formatStayDay(booking.checkIn)} → {formatStayDay(booking.checkOut)}
                    </td>
                    <td>{formatCents(booking.roomCents, booking.currency)}</td>
                    <td>
                      <code>{booking.code ?? "–"}</code>
                    </td>
                    <td>
                      {booking.checkOutReportedBy ? (
                        `Checked out (reported by ${booking.checkOutReportedBy})`
                      ) : (
                        <form method="post" action={`/check/${token}/mark`} className="inline">
                          <input type="hidden" name="bookingId" value={booking.id} />
                          {booking.mark ? (
                            <>
                              <strong>{markLabels[booking.mark]}</strong>
                              <button name="mark" value="">
                                Undo
                              </button>
                            </>
                          ) : (
                            <>
                              <span className="note">A stay</span>
                              <button name="mark" value="cancelled">
                                {markLabels.cancelled}
                              </button>
                              <button name="mark" value="no_show">
                                {markLabels.no_show}
                              </button>
                            </>
                          )}
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}

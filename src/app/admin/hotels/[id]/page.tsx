import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db";
import { type BookingStatus, bookingStatuses } from "@/db/schema";
import { bookingSystems } from "@/lib/booking-systems";
import { formatBps, formatCents } from "@/lib/money";
import { listBookingsForHotel } from "@/server/bookings";
import { listCreators } from "@/server/creators";
import { getHotel } from "@/server/hotels";
import { listCodesForHotel, listLinksForHotel } from "@/server/links";
import { publicBaseUrl } from "@/server/public-url";
import { addBookingAction, addCreatorToHotelAction, replaceCodeAction, setBookingStatusAction } from "../../actions";
import { ErrorNote } from "../../error-note";

const statusLabels: Record<BookingStatus, string> = {
  confirmed: "Confirmed",
  cancelled: "Cancelled",
  no_show: "No-show",
  checked_out: "Checked out",
};

const statusOptions = bookingStatuses.map((status) => (
  <option key={status} value={status}>
    {statusLabels[status]}
  </option>
));

export default async function HotelPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const [{ id }, { error }] = await Promise.all([params, searchParams]);
  const db = await getDb();
  const hotel = await getHotel(db, id);
  if (!hotel) notFound();

  const [links, codes, bookings, creators, baseUrl] = await Promise.all([
    listLinksForHotel(db, hotel.id),
    listCodesForHotel(db, hotel.id),
    listBookingsForHotel(db, hotel.id),
    listCreators(db),
    publicBaseUrl(),
  ]);
  const creatorsWithoutLink = creators.filter((creator) => !links.some((link) => link.creatorId === creator.id));
  const systemLabel = bookingSystems[hotel.bookingSystem]?.label ?? hotel.bookingSystem;

  return (
    <main>
      <p className="note">
        <Link href="/admin/hotels">← Hotels</Link>
      </p>
      <h1>{hotel.name}</h1>
      <p className="note">
        {systemLabel} · <a href={hotel.bookingPageUrl}>{hotel.bookingPageUrl}</a> · guests get{" "}
        {hotel.discountPercent}% off · commission {formatBps(hotel.commissionBps)}
      </p>
      <ErrorNote message={error} />

      <h2>Creators</h2>
      <p className="note">
        Until the {systemLabel} connection exists, also make each code on the hotel&apos;s Promos page in {systemLabel},
        with {hotel.discountPercent}% off.
      </p>
      {links.length === 0 ? (
        <p>No creators at this hotel yet.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Creator</th>
                <th>Link</th>
                <th>Code</th>
                <th>Clicks</th>
                <th>Bookings</th>
                <th>Replace the code</th>
              </tr>
            </thead>
            <tbody>
              {links.map((link) => (
                <tr key={link.id}>
                  <td>{link.creatorName}</td>
                  <td>
                    <code>{`${baseUrl}/${link.slug}`}</code>
                  </td>
                  <td>
                    <code>{link.code ?? "–"}</code>
                  </td>
                  <td>{link.clicks}</td>
                  <td>{link.bookingCount}</td>
                  <td>
                    <form action={replaceCodeAction.bind(null, hotel.id, link.id)} className="inline">
                      <input
                        name="code"
                        placeholder="New code"
                        aria-label={`New code for ${link.creatorName}`}
                        size={12}
                        required
                      />
                      <button>Replace</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3>Add a creator</h3>
      {creators.length === 0 ? (
        <p>
          First <Link href="/admin/creators">add a creator</Link>.
        </p>
      ) : creatorsWithoutLink.length === 0 ? (
        <p className="note">Every creator already has a link at this hotel.</p>
      ) : (
        <form action={addCreatorToHotelAction.bind(null, hotel.id)} className="form">
          <label>
            Creator
            <select name="creatorId" required>
              {creatorsWithoutLink.map((creator) => (
                <option key={creator.id} value={creator.id}>
                  {creator.name} (@{creator.handle})
                </option>
              ))}
            </select>
          </label>
          <label>
            Code
            <input name="code" placeholder={`Empty: handle and discount, like MIA${hotel.discountPercent}`} />
          </label>
          <label>
            Link
            <input name="slug" placeholder="Empty: handle and hotel, like mia-hotel-alpina" />
          </label>
          <button>Add creator</button>
        </form>
      )}

      <h2>Bookings</h2>
      {bookings.length === 0 ? (
        <p>No bookings yet.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Reference</th>
                <th>Creator</th>
                <th>Code</th>
                <th>Stay</th>
                <th>Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {bookings.map((booking) => (
                <tr key={booking.id}>
                  <td>{booking.reference}</td>
                  <td>{booking.creatorName}</td>
                  <td>
                    <code>{booking.code}</code>
                  </td>
                  <td>
                    {booking.checkIn} → {booking.checkOut}
                  </td>
                  <td>{formatCents(booking.amountCents, booking.currency)}</td>
                  <td>
                    <form action={setBookingStatusAction.bind(null, hotel.id, booking.id)} className="inline">
                      <select name="status" defaultValue={booking.status} aria-label={`Status of ${booking.reference}`}>
                        {statusOptions}
                      </select>
                      <button>Save</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {codes.length > 0 && (
        <>
          <h3>Add a booking</h3>
          <p className="note">
            Copy bookings that used a creator&apos;s code from {systemLabel}, until the connection reports them by
            itself.
          </p>
          <form action={addBookingAction.bind(null, hotel.id)} className="form">
            <label>
              Code
              <select name="codeId" required>
                {codes.map((code) => (
                  <option key={code.id} value={code.id}>
                    {code.code} ({code.creatorName}
                    {code.retiredAt ? ", retired" : ""})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Booking reference
              <input name="reference" required />
            </label>
            <div className="row">
              <label>
                Check-in
                <input name="checkIn" type="date" required />
              </label>
              <label>
                Check-out
                <input name="checkOut" type="date" required />
              </label>
            </div>
            <div className="row">
              <label>
                Amount paid
                <input name="amount" inputMode="decimal" placeholder="420.00" required />
              </label>
              <label>
                Currency
                <input name="currency" defaultValue="EUR" maxLength={3} required />
              </label>
            </div>
            <label>
              Status
              <select name="status" defaultValue="confirmed">
                {statusOptions}
              </select>
            </label>
            <button>Add booking</button>
          </form>
        </>
      )}
    </main>
  );
}

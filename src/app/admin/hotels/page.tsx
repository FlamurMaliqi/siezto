import Link from "next/link";
import { connection } from "next/server";
import { getDb } from "@/db";
import { bookingSystemNames, bookingSystems } from "@/lib/booking-systems";
import { formatBps } from "@/lib/money";
import { listHotels } from "@/server/hotels";
import { createHotelAction } from "../actions";
import { ErrorNote } from "../error-note";

export default async function HotelsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const { error } = await searchParams;
  const hotels = await listHotels(await getDb());

  return (
    <main>
      <h1>Hotels</h1>
      <ErrorNote message={error} />

      {hotels.length === 0 ? (
        <p>No hotels yet.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Hotel</th>
                <th>Booking system</th>
                <th>Guest discount</th>
                <th>Commission</th>
                <th>Creator&apos;s share</th>
                <th>Creators</th>
                <th>Bookings</th>
              </tr>
            </thead>
            <tbody>
              {hotels.map((hotel) => (
                <tr key={hotel.id}>
                  <td>
                    <Link href={`/admin/hotels/${hotel.id}`}>{hotel.name}</Link>
                  </td>
                  <td>{bookingSystems[hotel.bookingSystem]?.label ?? hotel.bookingSystem}</td>
                  <td>{hotel.discountPercent}%</td>
                  <td>{formatBps(hotel.commissionBps)}</td>
                  <td>{formatBps(hotel.creatorBps)}</td>
                  <td>{hotel.creatorCount}</td>
                  <td>{hotel.bookingCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Add a hotel</h2>
      <form action={createHotelAction} className="form">
        <label>
          Name
          <input name="name" required />
        </label>
        <label>
          Booking system
          <select name="bookingSystem">
            {bookingSystemNames.map((name) => (
              <option key={name} value={name}>
                {bookingSystems[name].label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Booking page
          <input name="bookingPageUrl" type="url" placeholder="https://alpina.booking.vayada.com" required />
        </label>
        <p className="note">
          For another booking system, put {"{code}"} where its address takes a discount code, like
          https://hotel-alpina.ch/book?promo={"{code}"}. Without it, the guest types the code in.
        </p>
        <p className="note">
          On Lodgify, use the rental&apos;s checkout page, like https://checkout.lodgify.com/seaside/501/reservation,
          and the creator&apos;s link fills in the code.
        </p>
        <div className="row">
          <label>
            Guest discount (%)
            <input name="discountPercent" type="number" min="1" max="90" defaultValue="10" required />
          </label>
          <label>
            Commission (%)
            <input name="commissionPercent" inputMode="decimal" defaultValue="10" required />
          </label>
        </div>
        <label>
          Creator&apos;s share of the room price (%)
          <input name="creatorPercent" inputMode="decimal" placeholder="Up to the commission. Creator Links keeps the rest." required />
        </label>
        <label className="check">
          <input name="perkPage" type="checkbox" />
          Show a perk page
        </label>
        <p className="note">
          Off, creators&apos; links go straight to the booking page. On, they first open a small page with the
          discount, the perk and the code. It helps most when the booking page can&apos;t fill in the code.
        </p>
        <label>
          Perk, if any
          <input name="perk" maxLength={60} placeholder="Like Free breakfast" />
        </label>
        <button>Add hotel</button>
      </form>
    </main>
  );
}

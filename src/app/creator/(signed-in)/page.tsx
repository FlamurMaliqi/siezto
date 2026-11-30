import { connection } from "next/server";
import { listCreatorLinks } from "@/server/creators";
import { publicBaseUrl } from "@/server/public-url";
import { requireCreator } from "../session";

// The creator's home: their hotels, with each one's code, link, clicks and bookings.
export default async function CreatorHome() {
  await connection();
  const { db, creator } = await requireCreator();
  const [hotelLinks, baseUrl] = await Promise.all([listCreatorLinks(db, creator.id), publicBaseUrl()]);
  const clicks = hotelLinks.reduce((sum, link) => sum + link.clicks, 0);
  const bookings = hotelLinks.reduce((sum, link) => sum + link.bookingCount, 0);

  return (
    <main>
      <h1>Your hotels</h1>
      {hotelLinks.length === 0 ? (
        <p>No hotels yet. Once Creator Links adds you to a hotel, its link and code show up here.</p>
      ) : (
        <>
          <p className="note">
            {hotelLinks.length} {hotelLinks.length === 1 ? "hotel" : "hotels"} · {clicks}{" "}
            {clicks === 1 ? "click" : "clicks"} · {bookings} {bookings === 1 ? "booking" : "bookings"}
          </p>
          <ul className="cards">
            {hotelLinks.map((link) => (
              <li key={link.linkId} className="card">
                <h2>{link.hotelName}</h2>
                <dl className="facts-list">
                  <dt>Your link</dt>
                  <dd className="copy-box">{`${baseUrl}/${link.slug}`}</dd>
                  <dt>Your code</dt>
                  <dd>
                    <strong>{link.code ?? "None yet"}</strong> · {link.discountPercent}% off
                    {link.perk ? ` · ${link.perk}` : ""}
                  </dd>
                </dl>
                <p className="numbers">
                  <span>
                    <strong>{link.clicks}</strong> {link.clicks === 1 ? "click" : "clicks"}
                  </span>
                  <span>
                    <strong>{link.bookingCount}</strong> {link.bookingCount === 1 ? "booking" : "bookings"}
                  </span>
                </p>
              </li>
            ))}
          </ul>
          <p className="note">
            Bookings count once the hotel tells us about them, and cancelled ones and no-shows don&apos;t count.
          </p>
        </>
      )}
    </main>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db";
import { type BookingStatus, bookingStatuses, type CheckMark } from "@/db/schema";
import { bookingSystems, connectorFor, connects, connectsWithKey, makesCodes } from "@/lib/booking-systems";
import { approvalDate, checkOutReported, commissionCents, earnsCommission, today } from "@/lib/commission";
import { mailboxFromEnv, readerFromEnv } from "@/lib/email-copies";
import { factReaderFromEnv, factTextLimit, factTopics, placeLimit, topicLabels } from "@/lib/hotel-facts";
import { formatBps, formatCents } from "@/lib/money";
import { listBookingsForHotel } from "@/server/bookings";
import { getConnection } from "@/server/connections";
import { listCreators } from "@/server/creators";
import { getEmailCopies, latestEmailPerBooking, listEmailsForHotel, listEmailsToCheck } from "@/server/email-copies";
import { getFactSheetPage } from "@/server/hotel-facts";
import { listHotelEmails } from "@/server/hotel-sign-in";
import { systemLabel as engineLabel } from "@/server/hotel-setup";
import { getHotel } from "@/server/hotels";
import { listCodesForHotel, listLinksForHotel } from "@/server/links";
import { publicBaseUrl } from "@/server/public-url";
import {
  addBookingAction,
  addCreatorToHotelAction,
  addFactAction,
  catchUpAction,
  changeFactAction,
  connectAction,
  connectWithKeyAction,
  disconnectAction,
  fetchEmailsAction,
  inviteHotelAction,
  markEmailCheckedAction,
  readFactsAction,
  removeFactAction,
  replaceCodeAction,
  sendCodesAction,
  setBookingStatusAction,
  setCheckEmailAction,
  setPerkPageAction,
  setPlaceAction,
  setWebsiteAction,
  turnOffEmailCopiesAction,
  turnOnEmailCopiesAction,
} from "../../actions";
import { ErrorNote } from "../../error-note";
import { outcomeLabels } from "./emails/outcome-labels";

const statusLabels: Record<BookingStatus, string> = {
  confirmed: "Confirmed",
  cancelled: "Cancelled",
  no_show: "No-show",
  checked_out: "Checked out",
};

const hotelMarkLabels: Record<CheckMark, string> = {
  cancelled: "the hotel marked it cancelled",
  no_show: "the hotel marked it a no-show",
};

const timeFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const formatTime = (time: Date) => `${timeFormat.format(time)} UTC`;

type BookingRow = Awaited<ReturnType<typeof listBookingsForHotel>>[number];

// What the hotel owes on a booking, and where that stands.
function commissionNote(booking: BookingRow, rates: { commissionBps: number; creatorBps: number }, onDay: string) {
  if (booking.invoiceId) {
    return (
      <>
        {formatCents(booking.billedCents ?? 0, booking.currency)} ·{" "}
        <Link href={`/admin/billing/invoices/${booking.invoiceId}`}>{booking.invoiceNumber}</Link>
      </>
    );
  }
  const marked = booking.hotelMark !== null && !checkOutReported(booking);
  if (marked || !earnsCommission({ status: booking.status, hasCode: booking.code !== null })) return "–";
  const { commissionCents: owed } = commissionCents(booking.amountCents - booking.extrasCents, rates);
  const approvedOn = approvalDate(booking.checkOut);
  return `${formatCents(owed, booking.currency)} · ${approvedOn <= onDay ? "approved" : `waiting until ${approvedOn}`}`;
}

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
  const [{ id }, { error, invited }] = await Promise.all([params, searchParams]);
  const db = await getDb();
  const hotel = await getHotel(db, id);
  if (!hotel) notFound();

  const [
    links,
    codes,
    bookings,
    creators,
    baseUrl,
    hotelConnection,
    copies,
    emails,
    emailsToCheck,
    emailOfBooking,
    signInEmails,
    factSheet,
  ] = await Promise.all([
      listLinksForHotel(db, hotel.id),
      listCodesForHotel(db, hotel.id),
      listBookingsForHotel(db, hotel.id),
      listCreators(db),
      publicBaseUrl(),
      getConnection(db, hotel.id),
      getEmailCopies(db, hotel.id),
      listEmailsForHotel(db, hotel.id),
      listEmailsToCheck(db, hotel.id),
      latestEmailPerBooking(db, hotel.id),
      listHotelEmails(db, hotel.id),
      getFactSheetPage(db, hotel.id),
    ]);
  const creatorsWithoutLink = creators.filter((creator) => !links.some((link) => link.creatorId === creator.id));
  const system = bookingSystems[hotel.bookingSystem];
  const systemLabel = system?.label ?? hotel.bookingSystem;
  const bookingPage = system?.bookingLink(hotel.bookingPageUrl, null) ?? hotel.bookingPageUrl;
  const canEverConnect = connects(hotel.bookingSystem);
  const connector = connectorFor(hotel.bookingSystem);
  const keyForm = connector && connectsWithKey(connector) ? connector.key : null;
  // Some booking systems can't take codes from Creator Links: the hotel makes them there by hand.
  const codesByHand = connector !== null && !makesCodes(connector);
  const connected = hotelConnection !== null && hotelConnection.disconnectedAt === null;
  const codesToSend = connected && !codesByHand && links.some((link) => link.code && !link.codeSent);
  const onDay = today();
  const mailbox = mailboxFromEnv();
  const copiesOn = copies !== null && copies.turnedOffAt === null;
  const emailLink = (emailId: string) => `/admin/hotels/${hotel.id}/emails/${emailId}`;
  const factReader = factReaderFromEnv();

  return (
    <main>
      <p className="note">
        <Link href="/admin/hotels">← Hotels</Link>
      </p>
      <h1>{hotel.name}</h1>
      <p className="note">
        {engineLabel(hotel) ?? systemLabel} · <a href={bookingPage}>{hotel.bookingPageUrl}</a> · guests get{" "}
        {hotel.discountPercent}% off · commission {formatBps(hotel.commissionBps)}, of which the creator gets{" "}
        {formatBps(hotel.creatorBps)}
      </p>
      <ErrorNote message={error} />

      <h2>Hotel sign-in</h2>
      <p className="note">
        The hotel sets itself up on its own pages, at <code>{`${baseUrl}/hotel`}</code>. Invite its email: it gets a
        link and a code to sign in, with no password.
        {signInEmails.length > 0 && ` Signs in now: ${signInEmails.join(", ")}.`}
      </p>
      {invited && (
        <p className="note">
          Sent. Until a real email service is set up, it waits in the <Link href="/admin/outbox">Outbox</Link>.
        </p>
      )}
      <form action={inviteHotelAction.bind(null, hotel.id)} className="inline">
        <input
          name="email"
          type="email"
          placeholder="reservations@hotel.com"
          aria-label="The hotel's email"
          size={32}
          required
        />
        <button>Invite</button>
      </form>

      {canEverConnect && <h2>{systemLabel} connection</h2>}
      {!canEverConnect ? null : connected ? (
        <>
          <p>
            Connected to {hotelConnection.externalHotelName} since {formatTime(hotelConnection.connectedAt)}.{" "}
            {codesByHand
              ? `${systemLabel} reports the bookings that use this hotel's codes.`
              : `Creator Links makes this hotel's codes in ${systemLabel}, and ${systemLabel} reports the bookings that use them.`}
          </p>
          <p className="note">Bookings are in up to {formatTime(hotelConnection.caughtUpAt)}.</p>
          <div className="buttons">
            <form action={catchUpAction.bind(null, hotel.id)}>
              <button>Check for missed bookings</button>
            </form>
            <form action={disconnectAction.bind(null, hotel.id)}>
              <button>Disconnect</button>
            </form>
          </div>
        </>
      ) : connector ? (
        <>
          <p className="note">
            {hotelConnection?.disconnectedAt
              ? codesByHand
                ? `Disconnected on ${formatTime(hotelConnection.disconnectedAt)}. `
                : `Disconnected on ${formatTime(hotelConnection.disconnectedAt)}, so its codes stopped working in ${systemLabel}. `
              : ""}
            {codesByHand
              ? `Connect once, and Creator Links hears about the bookings by itself.`
              : `Connect once, and Creator Links makes the codes in ${systemLabel} and hears about the bookings by itself.`}
          </p>
          {keyForm ? (
            <form action={connectWithKeyAction.bind(null, hotel.id)} className="form">
              <p className="note">{keyForm.instructions}</p>
              {keyForm.fields.map((field) => (
                <label key={field.name}>
                  {field.label}
                  <input name={field.name} type="password" autoComplete="off" required />
                </label>
              ))}
              <button>Connect {systemLabel}</button>
            </form>
          ) : (
            <form action={connectAction.bind(null, hotel.id)}>
              <button>Connect {systemLabel}</button>
            </form>
          )}
        </>
      ) : (
        <p className="note">The {systemLabel} connection isn&apos;t set up on this server. Its settings are in .env.example.</p>
      )}

      {!canEverConnect && (
        <>
          <h2>Booking email copies</h2>
          {!copiesOn ? (
            <>
              <p className="note">
                Many booking systems, like SiteMinder and Cloudbeds, can copy each booking email to another address.
                Turn this on to give the hotel its own address: Creator Links then reads each copied email and records
                the bookings that used a creator&apos;s code.
              </p>
              <form action={turnOnEmailCopiesAction.bind(null, hotel.id)}>
                <button>Turn on email copies</button>
              </form>
            </>
          ) : (
            <>
              {mailbox ? (
                <>
                  <p>
                    Copy booking emails to <code>{mailbox.addressFor(copies.token)}</code>
                  </p>
                  <p className="note">
                    The hotel adds it where its booking system copies booking emails to, like SiteMinder&apos;s
                    &quot;Reservation confirmation CC e-mail&quot;.
                  </p>
                </>
              ) : (
                <p className="note">Email copies aren&apos;t set up on this server. Their settings are in .env.example.</p>
              )}
              {!readerFromEnv() && <p className="note">Set ANTHROPIC_API_KEY, so the AI reads the emails.</p>}
              <div className="buttons">
                {mailbox && (
                  <form action={fetchEmailsAction.bind(null, hotel.id)}>
                    <button>Fetch new emails</button>
                  </form>
                )}
                <form action={turnOffEmailCopiesAction.bind(null, hotel.id)}>
                  <button>Turn off email copies</button>
                </form>
              </div>
            </>
          )}

          {emailsToCheck.length > 0 && (
            <>
              <h3>Check by hand</h3>
              <p className="note">
                The AI wasn&apos;t sure about these emails. If one is a booking with a creator&apos;s code, add it under
                Bookings. Then mark it as checked.
              </p>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Received</th>
                      <th>Email</th>
                      <th>Why</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {emailsToCheck.map((email) => (
                      <tr key={email.id}>
                        <td>{formatTime(email.receivedAt)}</td>
                        <td className="wrap">
                          <Link href={emailLink(email.id)}>{email.subject || "(no subject)"}</Link>
                        </td>
                        <td className="wrap">{email.note}</td>
                        <td>
                          <form action={markEmailCheckedAction.bind(null, hotel.id, email.id)}>
                            <button>Checked</button>
                          </form>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {emails.length > 0 && (
            <>
              <h3>Emails read</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Received</th>
                      <th>From</th>
                      <th>Email</th>
                      <th>What came of it</th>
                    </tr>
                  </thead>
                  <tbody>
                    {emails.map((email) => (
                      <tr key={email.id}>
                        <td>{formatTime(email.receivedAt)}</td>
                        <td>{email.fromAddress}</td>
                        <td className="wrap">
                          <Link href={emailLink(email.id)}>{email.subject || "(no subject)"}</Link>
                        </td>
                        <td className="wrap">
                          {outcomeLabels[email.outcome]}
                          {email.bookingReference && ` ${email.bookingReference}`}
                          {email.note && <span className="note"> · {email.note}</span>}
                          {email.checkedAt && <span className="note"> · checked</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}

      <h2>Perk page</h2>
      <p className="note">
        {hotel.perkPage
          ? "On: creators' links first open a small page with the discount, the perk and the code."
          : "Off: creators' links go straight to the booking page."}
      </p>
      <form action={setPerkPageAction.bind(null, hotel.id)} className="form">
        <label className="check">
          <input name="perkPage" type="checkbox" defaultChecked={hotel.perkPage} />
          Show a perk page
        </label>
        <label>
          Perk, if any
          <input name="perk" maxLength={60} defaultValue={hotel.perk ?? ""} placeholder="Like Free breakfast" />
        </label>
        <button>Save</button>
      </form>

      <h2>Fact sheet</h2>
      <p className="note">
        The AI reads the hotel&apos;s website and notes short facts, for creators&apos; assistant to answer followers
        from. The hotel checks and fixes them on its own page, <code>{`${baseUrl}/hotel/facts`}</code>, and you can
        fix them here. A re-read keeps every fact fixed by hand. <code>npm run daily</code> reads each website again
        after 30 days.
      </p>
      {!factReader && <p className="note">Set ANTHROPIC_API_KEY, so the AI reads hotel websites.</p>}
      <form action={setWebsiteAction.bind(null, hotel.id)} className="inline">
        <input
          name="website"
          defaultValue={hotel.website ?? ""}
          placeholder="hotel-alpina.ch"
          aria-label="The hotel's website"
          size={28}
        />
        <button>Save</button>
      </form>
      <p className="note">
        {factSheet.reading
          ? "Reading the website now. Reload in a minute."
          : factSheet.readAt
            ? `Read from ${factSheet.website ?? hotel.website} on ${formatTime(factSheet.readAt)}.`
            : "Not read yet."}
      </p>
      {factSheet.problem && (
        <p className="error">
          {factSheet.readAt ? "The last read didn't work" : "The website couldn't be read"}
          {factSheet.triedAt && ` (${formatTime(factSheet.triedAt)})`}: {factSheet.problem}
        </p>
      )}
      {hotel.website && factReader && !factSheet.reading && (
        <form action={readFactsAction.bind(null, hotel.id)}>
          <button>Read the website again</button>
        </form>
      )}
      <h3>Town and country</h3>
      <form action={setPlaceAction.bind(null, hotel.id)} className="inline">
        <input name="town" defaultValue={factSheet.town ?? ""} placeholder="Town" aria-label="Town" maxLength={placeLimit} size={12} />
        <input
          name="country"
          defaultValue={factSheet.country ?? ""}
          placeholder="Country"
          aria-label="Country"
          maxLength={placeLimit}
          size={12}
        />
        <button>Save</button>
      </form>
      <p className="note">
        {factSheet.placeFixedByHotel
          ? "Typed by hand, so a re-read keeps them. Empty both to let the website decide again."
          : "From the website."}
      </p>
      <h3>Facts</h3>
      {factSheet.facts.length === 0 && <p className="note">No facts yet.</p>}
      {factSheet.facts.length > 0 && (
        <div className="table-wrap">
          <table className="facts fact-sheet">
            <thead>
              <tr>
                <th>Topic</th>
                <th>Fact</th>
                <th>From</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {factSheet.facts.map((fact) => (
                <tr key={fact.id}>
                  <td className="keep">{topicLabels[fact.topic]}</td>
                  <td>
                    {fact.text}
                    <details>
                      <summary>Change</summary>
                      <form action={changeFactAction.bind(null, hotel.id, fact.id)} className="form">
                        <textarea
                          name="text"
                          rows={3}
                          defaultValue={fact.text}
                          maxLength={factTextLimit}
                          aria-label={`New text for: ${fact.text}`}
                          required
                        />
                        <button>Save</button>
                      </form>
                    </details>
                  </td>
                  <td>
                    {fact.fixedByHotel ? (
                      fact.changed ? (
                        "Changed by hand"
                      ) : (
                        "Added by hand"
                      )
                    ) : fact.sourceUrl ? (
                      <a href={fact.sourceUrl}>{fact.sourceUrl.replace(/^https?:\/\/(www\.)?/, "")}</a>
                    ) : (
                      "–"
                    )}
                  </td>
                  <td className="keep">
                    <form action={removeFactAction.bind(null, hotel.id, fact.id)}>
                      <button>Remove</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h3>Add a fact</h3>
      <form action={addFactAction.bind(null, hotel.id)} className="form">
        <label>
          About
          <select name="topic" defaultValue="other">
            {factTopics.map((topic) => (
              <option key={topic} value={topic}>
                {topicLabels[topic]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Fact
          <textarea name="text" rows={3} maxLength={factTextLimit} placeholder="Like: Dogs are welcome for €10 a night." required />
        </label>
        <button>Add fact</button>
      </form>

      <h2>Creators</h2>
      {codesByHand ? (
        <p className="note">
          Make each code in {systemLabel} by hand, with {hotel.discountPercent}% off, spelled exactly as below.{" "}
          {systemLabel} doesn&apos;t take codes from Creator Links. When a code is replaced, turn the old one off there.
        </p>
      ) : (
        !connected && (
          <p className="note">
            {canEverConnect
              ? `Until the hotel is connected, also make each code on the hotel's Promos page in ${systemLabel}, with ${hotel.discountPercent}% off.`
              : `Also make each code in the hotel's booking system, with ${hotel.discountPercent}% off. Creator Links can't connect to it, so it doesn't make them there.`}
          </p>
        )
      )}
      {codesToSend && (
        <div className="buttons">
          <p className="note">Some codes aren&apos;t in {systemLabel} yet.</p>
          <form action={sendCodesAction.bind(null, hotel.id)}>
            <button>Send codes to {systemLabel}</button>
          </form>
        </div>
      )}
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
                    {connected && !codesByHand && link.code && (
                      <span className="note"> · {link.codeSent ? `in ${systemLabel}` : `not in ${systemLabel} yet`}</span>
                    )}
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

      <h2>Monthly check</h2>
      <p className="note">
        On the 1st of each month, this address gets a link to the hotel&apos;s creator bookings on the coming bill, to
        mark any that were cancelled or where the guest didn&apos;t come. Without one, the hotel is billed without a
        check.
      </p>
      <form action={setCheckEmailAction.bind(null, hotel.id)} className="inline">
        <input
          name="checkEmail"
          type="email"
          defaultValue={hotel.checkEmail ?? ""}
          placeholder="reservations@hotel.com"
          aria-label="Email for the monthly check"
          size={32}
        />
        <button>Save</button>
      </form>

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
                <th>Room price</th>
                <th>From</th>
                <th>Status</th>
                <th>Commission</th>
              </tr>
            </thead>
            <tbody>
              {bookings.map((booking) => (
                <tr key={booking.id}>
                  <td>{booking.reference}</td>
                  <td>{booking.creatorName ?? "Nobody: the code was taken off"}</td>
                  <td>
                    <code>{booking.code ?? "–"}</code>
                  </td>
                  <td>
                    {booking.checkIn} → {booking.checkOut}
                  </td>
                  <td>{formatCents(booking.amountCents - booking.extrasCents, booking.currency)}</td>
                  <td>
                    {booking.source === "manual" ? "By hand" : booking.source === "email" ? "Email copy" : systemLabel}
                    {emailOfBooking.has(booking.id) && (
                      <>
                        {" · "}
                        <Link href={emailLink(emailOfBooking.get(booking.id) ?? "")}>email</Link>
                      </>
                    )}
                  </td>
                  <td>
                    {booking.source === "manual" || booking.source === "email" ? (
                      <form action={setBookingStatusAction.bind(null, hotel.id, booking.id)} className="inline">
                        <select name="status" defaultValue={booking.status} aria-label={`Status of ${booking.reference}`}>
                          {statusOptions}
                        </select>
                        <button>Save</button>
                      </form>
                    ) : (
                      statusLabels[booking.status]
                    )}
                    {booking.hotelMark && (
                      <span className="note">
                        {" "}
                        · {hotelMarkLabels[booking.hotelMark]}
                        {checkOutReported(booking) && `, but ${systemLabel} reported the check-out, which wins`}
                      </span>
                    )}
                  </td>
                  <td>{commissionNote(booking, hotel, onDay)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {codes.length > 0 && !connected && (
        <>
          <h3>Add a booking</h3>
          <p className="note">
            {canEverConnect
              ? `Copy bookings that used a creator's code from ${systemLabel}, until the hotel is connected and ${systemLabel} reports them by itself.`
              : "Copy bookings that used a creator's code from the hotel's booking system."}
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
                Room price, without extras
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

import Link from "next/link";
import { connection } from "next/server";
import { ErrorNote } from "@/app/admin/error-note";
import { factReaderFromEnv, factTextLimit, factTopics, placeLimit, topicLabels } from "@/lib/hotel-facts";
import { getFactSheetPage, type ListedFact } from "@/server/hotel-facts";
import { requireHotel } from "../../session";

// The hotel's fact sheet (CRE-22): what we read on its website, by topic,
// for creators' assistant to answer followers from. The hotel changes, adds
// or removes facts here. It's optional and not one of the setup steps, so
// setup stays at about 10 minutes.

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });

export default async function FactsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const [{ error }, { db, hotel }] = await Promise.all([searchParams, requireHotel()]);
  const sheet = await getFactSheetPage(db, hotel.id);
  const canRead = factReaderFromEnv() !== null;
  const groups = factTopics
    .map((topic) => ({ topic, facts: sheet.facts.filter((fact) => fact.topic === topic) }))
    .filter((group) => group.facts.length > 0);
  const place = [sheet.town, sheet.country].filter(Boolean).join(", ");

  return (
    <main className="facts-page">
      <p className="step-count">
        <Link href="/hotel">All steps</Link> · Optional
      </p>
      <h1>Your hotel&apos;s facts</h1>
      <p>
        Followers ask creators things like &ldquo;Is breakfast included?&rdquo; or &ldquo;Can I bring my dog?&rdquo; We
        read your website and note short facts to answer from. Check them, and fix anything that&apos;s wrong.
      </p>
      <ErrorNote message={error} />

      <div className="status">
        <ReadStatus sheet={sheet} website={hotel.website} canRead={canRead} />
        {hotel.website && canRead && !sheet.reading && (
          <form method="post" action="/hotel/facts/read">
            <button>{sheet.readAt ? "Read the website again" : "Read my website"}</button>
          </form>
        )}
      </div>

      <h2>Where you are</h2>
      <div className="card fact">
        <p>{place || "Not known yet"}</p>
        <p className="note">{sheet.placeFixedByHotel ? "Typed by hand" : place ? "From your website" : "Add it, so followers know which hotel is yours."}</p>
        <details>
          <summary>Change</summary>
          <form method="post" action="/hotel/facts/save" className="form">
            <input type="hidden" name="do" value="place" />
            <label>
              Town
              <input name="town" defaultValue={sheet.town ?? ""} maxLength={placeLimit} placeholder="Lisbon" />
            </label>
            <label>
              Country
              <input name="country" defaultValue={sheet.country ?? ""} maxLength={placeLimit} placeholder="Portugal" />
            </label>
            <button className="primary">Save</button>
          </form>
        </details>
      </div>

      {groups.length === 0 ? (
        <p className="note">No facts yet.</p>
      ) : (
        groups.map(({ topic, facts }) => (
          <section key={topic}>
            <h2>{topicLabels[topic]}</h2>
            <ul className="fact-list">
              {facts.map((fact) => (
                <FactItem key={fact.id} fact={fact} />
              ))}
            </ul>
          </section>
        ))
      )}

      <h2>Add a fact</h2>
      <form method="post" action="/hotel/facts/save" className="form">
        <input type="hidden" name="do" value="add" />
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
        <button className="primary">Add</button>
      </form>
    </main>
  );
}

function ReadStatus({
  sheet,
  website,
  canRead,
}: {
  sheet: Awaited<ReturnType<typeof getFactSheetPage>>;
  website: string | null;
  canRead: boolean;
}) {
  if (!website) {
    return (
      <p>
        Add your website in <Link href="/hotel/website">step 1</Link>, and we read it.
      </p>
    );
  }
  if (sheet.reading) {
    return <p>We&apos;re reading your website now. It takes about a minute: reload this page to see the facts.</p>;
  }
  const readFrom = sheet.readAt && (
    <p>
      Read from {host(sheet.website ?? website)} on {dateFormat.format(sheet.readAt)}. We read it again each month, and
      your changes stay.
    </p>
  );
  return (
    <>
      {readFrom}
      {sheet.problem && (
        <p className="error">
          {sheet.readAt ? "The last read didn't work" : "We couldn't read your website"}: {sheet.problem}
        </p>
      )}
      {!sheet.readAt && !sheet.problem && (
        <p>{canRead ? "We haven't read your website yet." : "Reading websites isn't switched on yet. Add facts yourself in the meantime."}</p>
      )}
    </>
  );
}

function FactItem({ fact }: { fact: ListedFact }) {
  return (
    <li className="card fact">
      <p>{fact.text}</p>
      <p className="note">
        {fact.fixedByHotel ? (
          fact.changed ? (
            "Changed by hand"
          ) : (
            "Added by hand"
          )
        ) : fact.sourceUrl ? (
          <>
            From{" "}
            <a href={fact.sourceUrl} target="_blank" rel="noreferrer">
              {host(fact.sourceUrl, true)}
            </a>
          </>
        ) : null}
      </p>
      <details>
        <summary>Change or remove</summary>
        <form method="post" action="/hotel/facts/save" className="form">
          <input type="hidden" name="fact" value={fact.id} />
          <label>
            Fact
            <textarea name="text" rows={3} defaultValue={fact.text} maxLength={factTextLimit} required />
          </label>
          <div className="buttons">
            <button name="do" value="change" className="primary">
              Save
            </button>
            <button name="do" value="remove" formNoValidate>
              Remove
            </button>
          </div>
        </form>
      </details>
    </li>
  );
}

// An address without https:// and www., like hotel-alpina.ch/zimmer.
function host(address: string, withPath = false): string {
  if (!URL.canParse(address)) return address;
  const url = new URL(address);
  const name = url.hostname.replace(/^www\./, "");
  return withPath && url.pathname !== "/" ? `${name}${url.pathname.replace(/\/$/, "")}` : name;
}

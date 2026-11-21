import { connection } from "next/server";
import { ErrorNote } from "@/app/admin/error-note";
import { type Finding, findBookingSystem } from "@/lib/booking-system-finder/find";
import { systemSignatures } from "@/lib/booking-system-finder/systems";
import { systemLabel } from "@/server/hotel-setup";
import { requireHotel } from "../../session";
import { StepHeading } from "../steps";

// Step 1: the hotel types its website, the finder looks behind its Book
// button, and the hotel says whether that's right or picks its system.
const systemsByName = [...systemSignatures].sort((a, b) => a.label.localeCompare(b.label));

export default async function WebsiteStep({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const [{ website, error }, { hotel }] = await Promise.all([searchParams, requireHotel()]);
  const typed = typeof website === "string" ? website.trim() : "";
  const finding = typed ? await findBookingSystem(typed) : null;
  const saved = systemLabel(hotel);

  return (
    <main>
      <StepHeading number={1} />
      <p>Type your hotel&apos;s website. We look at its Book button to find your booking system.</p>
      <ErrorNote message={error} />
      <form method="get" action="/hotel/website" className="form">
        <label>
          Website
          <input
            name="website"
            defaultValue={typed || hotel.website || ""}
            placeholder="hotel-alpina.ch"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            required
          />
        </label>
        <button className={finding ? undefined : "primary"}>Find my booking system</button>
      </form>

      {finding ? (
        <Result finding={finding} />
      ) : (
        hotel.website && (
          <p className="note">
            Saved: {saved ?? "a booking system that isn't on our list"}. To change it, find it again or{" "}
            <a href="#pick">pick it from the list</a>.
          </p>
        )
      )}
      {!finding && hotel.website && <PickForm website={hotel.website} found={null} selected={hotel.bookingEngine} />}
    </main>
  );
}

function Result({ finding }: { finding: Finding }) {
  const found = {
    engine: finding.system?.id ?? null,
    page: finding.bookingPageUrl,
    pageWithCode: finding.bookingPageWithCode,
  };
  if (!finding.system) {
    return (
      <>
        <h2>We couldn&apos;t tell</h2>
        <p>{finding.problem ?? "We couldn't tell which booking system your website uses."} Pick it from the list instead.</p>
        <PickForm website={finding.website} found={found} selected={null} />
      </>
    );
  }
  return (
    <>
      <h2>Is this right?</h2>
      <div className="card">
        <p>
          Your booking system looks like <strong>{finding.system.label}</strong>.
        </p>
        {finding.bookingPageUrl && <p className="note url">Booking page: {finding.bookingPageUrl}</p>}
        {finding.confidence === "low" && <p className="note">We&apos;re not sure about this one, so check it.</p>}
        <form method="post" action="/hotel/website/save">
          <FoundFields website={finding.website} found={found} />
          <input type="hidden" name="engine" value={finding.system.id} />
          <button className="primary">Yes, that&apos;s right</button>
        </form>
      </div>
      <PickForm website={finding.website} found={found} selected={finding.system.id} title="Not right? Pick yours" />
    </>
  );
}

type Found = { engine: string | null; page: string | null; pageWithCode: string | null };

function FoundFields({ website, found }: { website: string; found: Found | null }) {
  return (
    <>
      <input type="hidden" name="website" value={website} />
      {found && (
        <>
          <input type="hidden" name="foundEngine" value={found.engine ?? "none"} />
          <input type="hidden" name="page" value={found.page ?? ""} />
          <input type="hidden" name="pageWithCode" value={found.pageWithCode ?? ""} />
        </>
      )}
    </>
  );
}

function PickForm({
  website,
  found,
  selected,
  title = "Pick your booking system",
}: {
  website: string;
  found: Found | null;
  selected: string | null;
  title?: string;
}) {
  return (
    <>
      <h3 id="pick">{title}</h3>
      <form method="post" action="/hotel/website/save" className="form">
        <FoundFields website={website} found={found} />
        <label>
          Booking system
          <select name="engine" defaultValue={selected ?? "none"}>
            {systemsByName.map((system) => (
              <option key={system.id} value={system.id}>
                {system.label}
              </option>
            ))}
            <option value="none">Something else</option>
          </select>
        </label>
        <button>Save</button>
      </form>
    </>
  );
}

import { connection } from "next/server";
import { type Confidence, type Finding, findBookingSystem } from "@/lib/booking-system-finder/find";
import { connectionLabels } from "@/lib/booking-system-finder/systems";

// Type a hotel's website and see which booking system the finder recognises.
// Nothing is saved.

const confidenceLabels: Record<Confidence, string> = {
  high: "Sure: it found the booking page's address",
  medium: "Fairly sure: its booking widget is behind the Book button",
  low: "A guess: check by hand",
};

export default async function FinderPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const { website } = await searchParams;
  const typed = typeof website === "string" ? website.trim() : "";
  const finding = typed ? await findBookingSystem(typed) : null;

  return (
    <main>
      <h1>Find a booking system</h1>
      <p className="note">
        Type a hotel&apos;s website. Creator Links opens its home page and follows its Book button, a few requests at most.
      </p>
      <form action="/admin/finder" method="get" className="form">
        <label>
          Website
          <input name="website" defaultValue={typed} placeholder="hotel-alpina.ch" required />
        </label>
        <button>Find</button>
      </form>

      {finding && (
        <>
          <h2>{finding.system ? finding.system.label : "Not recognised"}</h2>
          {finding.problem ? (
            <p className="error" role="alert">
              {finding.problem}
            </p>
          ) : (
            <Result finding={finding} />
          )}
        </>
      )}
    </main>
  );
}

function Result({ finding }: { finding: Finding }) {
  return (
    <div className="table-wrap">
      <table className="facts">
        <tbody>
          <tr>
            <th>How sure</th>
            <td>{finding.system ? confidenceLabels[finding.confidence] : "–"}</td>
          </tr>
          <tr>
            <th>Booking page</th>
            <td>{finding.bookingPageUrl ?? "Not found"}</td>
          </tr>
          <tr>
            <th>Link with a code</th>
            <td>
              {finding.bookingPageWithCode ??
                (finding.system ? "No place for a code in the address: the guest types it in." : "Unknown")}
            </td>
          </tr>
          <tr>
            <th>How we hear about bookings</th>
            <td>
              {connectionLabels[finding.connects]}
              {finding.later === "app" && " Later: its app connection, once the booking system approves us."}
            </td>
          </tr>
          <tr>
            <th>What it saw</th>
            <td>
              {finding.clues.length === 0 ? (
                "Nothing"
              ) : (
                <ul>
                  {finding.clues.map((clue) => (
                    <li key={clue}>{clue}</li>
                  ))}
                </ul>
              )}
            </td>
          </tr>
          <tr>
            <th>Pages opened</th>
            <td>
              {finding.requested.length === 0 ? (
                "None"
              ) : (
                <ul>
                  {finding.requested.map((url, index) => (
                    <li key={`${index}-${url}`}>{url}</li>
                  ))}
                </ul>
              )}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

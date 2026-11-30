import Link from "next/link";
import { connection } from "next/server";
import { getDb } from "@/db";
import { listAllCreatorEmails } from "@/server/creator-sign-in";
import { listCreators } from "@/server/creators";
import { publicBaseUrl } from "@/server/public-url";
import { createCreatorAction, inviteCreatorAction, setPayoutDetailsAction } from "../actions";
import { ErrorNote } from "../error-note";

export default async function CreatorsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const { error, invited } = await searchParams;
  const db = await getDb();
  const [creators, signInEmails, baseUrl] = await Promise.all([listCreators(db), listAllCreatorEmails(db), publicBaseUrl()]);

  return (
    <main>
      <h1>Creators</h1>
      <ErrorNote message={error} />
      <p className="note">
        Creators see their hotels, links and Instagram assistant on their own pages, at{" "}
        <code>{`${baseUrl}/creator`}</code>. Invite a creator&apos;s email: it gets a link and a code to sign in, with no
        password.
      </p>
      {invited && (
        <p className="note">
          Sent. Until a real email service is set up, it waits in the <Link href="/admin/outbox">Outbox</Link>.
        </p>
      )}

      {creators.length === 0 ? (
        <p>No creators yet.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Handle</th>
                <th>Email</th>
                <th>Hotels</th>
                <th>Payout details</th>
                <th>Signs in</th>
              </tr>
            </thead>
            <tbody>
              {creators.map((creator) => (
                <tr key={creator.id}>
                  <td>{creator.name}</td>
                  <td>@{creator.handle}</td>
                  <td>{creator.email ?? "–"}</td>
                  <td>{creator.hotelCount}</td>
                  <td>
                    <form action={setPayoutDetailsAction.bind(null, creator.id)} className="inline">
                      <span className="note">{creator.hasPayoutDetails ? "Saved" : "Missing"}</span>
                      <input
                        name="payoutDetails"
                        placeholder={creator.hasPayoutDetails ? "Replace" : "IBAN or PayPal"}
                        aria-label={`Payout details for ${creator.name}`}
                        size={18}
                        required
                      />
                      <button>Save</button>
                    </form>
                  </td>
                  <td>
                    <form action={inviteCreatorAction.bind(null, creator.id)} className="inline">
                      <span className="note">{signInEmails.get(creator.id)?.join(", ") ?? "Not invited"}</span>
                      <input
                        name="email"
                        type="email"
                        defaultValue={signInEmails.has(creator.id) ? "" : (creator.email ?? "")}
                        placeholder="creator@example.com"
                        aria-label={`Email to invite for ${creator.name}`}
                        size={22}
                        required
                      />
                      <button>Invite</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Add a creator</h2>
      <form action={createCreatorAction} className="form">
        <label>
          Name
          <input name="name" required />
        </label>
        <label>
          Handle
          <input name="handle" placeholder="mia" required />
        </label>
        <label>
          Email
          <input name="email" type="email" />
        </label>
        <label>
          Payout details
          <input name="payoutDetails" placeholder="IBAN and name, or a PayPal address" />
        </label>
        <button>Add creator</button>
      </form>
    </main>
  );
}

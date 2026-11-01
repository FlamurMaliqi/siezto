import { connection } from "next/server";
import { getDb } from "@/db";
import { listCreators } from "@/server/creators";
import { createCreatorAction, setPayoutDetailsAction } from "../actions";
import { ErrorNote } from "../error-note";

export default async function CreatorsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const { error } = await searchParams;
  const creators = await listCreators(await getDb());

  return (
    <main>
      <h1>Creators</h1>
      <ErrorNote message={error} />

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

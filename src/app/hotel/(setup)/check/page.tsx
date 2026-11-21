import { connection } from "next/server";
import { ErrorNote } from "@/app/admin/error-note";
import { requireHotel } from "../../session";
import { StepHeading } from "../steps";

// Step 3: where the monthly check goes. It starts with the sign-in email.
export default async function CheckStep({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const [{ error }, { hotel, email }] = await Promise.all([searchParams, requireHotel()]);

  return (
    <main>
      <StepHeading number={3} />
      <p>
        On the 1st of each month, we email you the bookings made with a creator&apos;s code. If one was cancelled or the
        guest didn&apos;t come, mark it by the 7th. If everything is right, you do nothing.
      </p>
      <ErrorNote message={error} />
      <form method="post" action="/hotel/check/save" className="form">
        <label>
          Send it to
          <input name="checkEmail" type="email" autoComplete="email" defaultValue={hotel.checkEmail ?? email} required />
        </label>
        <button className="primary">Save and continue</button>
      </form>
    </main>
  );
}

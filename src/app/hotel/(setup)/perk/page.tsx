import { connection } from "next/server";
import { requireHotel } from "../../session";
import { StepHeading } from "../steps";

// Step 4: the perk page on or off. It's off unless the hotel turns it on.
export default async function PerkStep() {
  await connection();
  const { hotel } = await requireHotel();

  return (
    <main>
      <StepHeading number={4} />
      <p>
        On, a creator&apos;s link first opens a small page with your discount and the creator&apos;s code, then a button to
        your booking page. Off, it goes straight to your booking page.
      </p>
      <form method="post" action="/hotel/perk/save" className="form">
        <label className="check">
          <input name="perkPage" type="checkbox" defaultChecked={hotel.perkPage} />
          Show a perk page
        </label>
        <button className="primary">Save and finish</button>
      </form>
    </main>
  );
}

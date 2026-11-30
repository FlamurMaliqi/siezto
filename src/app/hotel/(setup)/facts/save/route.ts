import type { NextRequest } from "next/server";
import { InputError } from "@/server/errors";
import { addFact, changeFact, removeFact, setPlace } from "@/server/hotel-facts";
import { fromThisSite, hotelFromRequest, readForm, refused, seeOther } from "../../../session";

// The hotel's fixes to its fact sheet: "do" says which. Each acts only on the
// signed-in hotel's sheet, whatever else the form says.
export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const signedIn = await hotelFromRequest(request);
  if (!signedIn) return seeOther("/hotel/sign-in");
  const field = await readForm(request);
  const { db, hotel } = signedIn;
  try {
    switch (field("do")) {
      case "place":
        await setPlace(db, hotel.id, { town: field("town"), country: field("country") });
        break;
      case "add":
        await addFact(db, hotel.id, { topic: field("topic"), text: field("text") });
        break;
      case "change":
        await changeFact(db, hotel.id, field("fact"), field("text"));
        break;
      case "remove":
        await removeFact(db, hotel.id, field("fact"));
        break;
      default:
        return seeOther("/hotel/facts", "Something went wrong. Try again.");
    }
  } catch (error) {
    if (error instanceof InputError) return seeOther("/hotel/facts", error.message);
    throw error;
  }
  return seeOther("/hotel/facts");
}

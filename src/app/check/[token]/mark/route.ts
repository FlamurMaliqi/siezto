import { getDb } from "@/db";
import { type CheckMark, checkMarks } from "@/db/schema";
import { InputError } from "@/server/errors";
import { markBooking } from "@/server/monthly-checks";

// Where the hotel's list posts a mark, or "" to take it off. It's public:
// the secret in the link lets the hotel in, and only to its own list for
// that month. It's a plain form post, not a server action, so the admin's
// actions can't be reached through it.
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const form = await request.formData().catch(() => null);
  const mark = String(form?.get("mark") ?? "");
  const bookingId = String(form?.get("bookingId") ?? "");
  const back = `/check/${encodeURIComponent(token)}`;
  try {
    await markBooking(await getDb(), { token, bookingId, mark: readMark(mark) });
    return seeOther(`${back}#booking-${encodeURIComponent(bookingId)}`);
  } catch (error) {
    // The list shows the message. A wrong link's list answers 404.
    if (!(error instanceof InputError)) throw error;
    return seeOther(`${back}?error=${encodeURIComponent(error.message)}`);
  }
}

function readMark(value: string): CheckMark | null {
  if (value === "") return null;
  if ((checkMarks as readonly string[]).includes(value)) return value as CheckMark;
  throw new InputError("Pick Cancelled or The guest didn't come.");
}

// Back to the list, which then shows the change.
function seeOther(location: string) {
  return new Response(null, { status: 303, headers: { location, "cache-control": "no-store" } });
}

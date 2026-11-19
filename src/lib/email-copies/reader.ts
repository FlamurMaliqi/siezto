import { z } from "zod";

// What an AI reads in a copied booking email. Creator Links only talks to the
// AI through this, so tests use a pretend reader and the AI can change later.

export const emailKinds = ["new_booking", "change", "cancellation", "not_a_booking"] as const;

// The AI's answer, in the shape it has to answer in. Amounts are in the
// currency's normal units, like 420.5; dates are YYYY-MM-DD.
export const emailReadingSchema = z.object({
  kind: z.enum(emailKinds).describe(
    "new_booking: confirms a new booking. change: a booking was modified. cancellation: a booking was cancelled. not_a_booking: anything else, like an invoice, a newsletter or a guest's question.",
  ),
  reference: z
    .string()
    .nullable()
    .describe("The booking system's reference or confirmation number for the booking, exactly as written. Null if none."),
  checkIn: z.string().nullable().describe("The arrival date as YYYY-MM-DD. Null if the email doesn't show it."),
  checkOut: z.string().nullable().describe("The departure date as YYYY-MM-DD. Null if the email doesn't show it."),
  currency: z.string().nullable().describe("The 3-letter currency code of the prices, like EUR or USD. Null if unclear."),
  roomPrice: z
    .number()
    .nullable()
    .describe(
      "What the guest pays for the room or rooms for the whole stay, after any discount, without extras. Leave out a city or tourist tax shown on its own line. Null if the email doesn't show it.",
    ),
  extrasPrice: z
    .number()
    .nullable()
    .describe(
      "What the guest pays in total for extras such as breakfast, parking or transfers. 0 if the booking has none. Null if unclear.",
    ),
  code: z
    .string()
    .nullable()
    .describe(
      "The promo, discount or voucher code the guest booked with, exactly as written. Null if the email shows none. A rate's name is not a code unless the email calls it one.",
    ),
  sure: z
    .boolean()
    .describe(
      "True only if the email clearly says all of the above. False if anything is unclear, contradictory or missing, or the email holds more than one booking.",
    ),
  doubts: z.string().nullable().describe("If not sure: what is unclear, in one short plain sentence. Otherwise null."),
});

export type EmailReading = z.infer<typeof emailReadingSchema>;

// The email as the reader gets it: the HTML already turned into text.
export type EmailToRead = { from: string; subject: string; text: string };

export type BookingEmailReader = {
  read(email: EmailToRead): Promise<EmailReading>;
};

// The AI couldn't read the email, safe to show in the admin as is. When it
// may work next time, for example after the AI was down, the email is read
// again later; otherwise someone checks it by hand.
export class EmailReadingError extends Error {
  constructor(
    message: string,
    readonly tryAgain = true,
  ) {
    super(message);
  }
}

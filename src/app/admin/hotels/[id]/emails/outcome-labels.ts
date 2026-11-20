import type { EmailOutcome } from "@/db/schema";

export const outcomeLabels: Record<EmailOutcome, string> = {
  unread: "Not read yet",
  booked: "Booked",
  updated: "Booking updated",
  not_ours: "Ignored",
  not_a_booking: "Ignored",
  check: "Check by hand",
};

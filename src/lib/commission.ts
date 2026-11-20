import type { BookingStatus } from "@/db/schema";

// Creators earn only after the stay. A booking's commission is approved 14
// days after its check-out date, unless it was cancelled or a no-show. If
// the desk never checks the guest out, it still counts from that date.
export const approvalDays = 14;

// Dates are "YYYY-MM-DD" and months "YYYY-MM", in UTC.
export function addDays(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

export function approvalDate(checkOut: string): string {
  return addDays(checkOut, approvalDays);
}

// Only a booking that still has a creator's code and wasn't called off earns.
export function earnsCommission(booking: { status: BookingStatus; hasCode: boolean }): boolean {
  return booking.hasCode && (booking.status === "confirmed" || booking.status === "checked_out");
}

// What the hotel pays on the room price, and the creator's part of it.
export function commissionCents(roomCents: number, rates: { commissionBps: number; creatorBps: number }) {
  return {
    commissionCents: Math.round((roomCents * rates.commissionBps) / 10000),
    creatorCents: Math.round((roomCents * rates.creatorBps) / 10000),
  };
}

// The hotel's monthly check: the list for a month's bill goes out on the 1st
// of the next month, the hotel can mark bookings until the end of the 7th,
// and the bill goes out on the 8th.
export const lastMarkingDay = 7;

// When the booking system itself reports that the guest checked out, that
// wins over the hotel's mark, and the booking earns, also when the report
// came after the mark. In every other case the hotel's mark wins (Flamur,
// 2026-11-20). A status typed in by hand isn't a report from the booking
// system, and neither is one on an email copy's booking: email copies only
// ever say confirmed or cancelled, so its check-out was typed in by hand.
// billing.ts has the same rule in SQL.
export function checkOutReported(booking: { status: BookingStatus; source: string }): boolean {
  return booking.status === "checked_out" && booking.source !== "manual" && booking.source !== "email";
}

export function markingDeadline(month: string): string {
  return addDays(lastDayOfMonth(month), lastMarkingDay);
}

export function billingDay(month: string): string {
  return addDays(markingDeadline(month), 1);
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isMonth(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function lastDayOfMonth(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
}

// The month before the one this date is in.
export function monthBefore(date: string): string {
  return addDays(`${date.slice(0, 7)}-01`, -1).slice(0, 7);
}

export function formatMonth(month: string): string {
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
}

// "2026-12-07" → "7 December 2026".
export function formatDay(date: string): string {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

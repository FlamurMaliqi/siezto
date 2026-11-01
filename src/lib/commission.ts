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

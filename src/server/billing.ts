import {
  and,
  asc,
  desc,
  eq,
  exists,
  getTableColumns,
  inArray,
  isNotNull,
  isNull,
  lte,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import type { Db } from "@/db";
import {
  billedMonths,
  bookings,
  codes,
  commissions,
  creators,
  hotels,
  invoices,
  links,
  monthlyCheckBookings,
  monthlyChecks,
  payouts,
} from "@/db/schema";
import {
  addDays,
  approvalDate,
  approvalDays,
  commissionCents,
  formatDay,
  formatMonth,
  isMonth,
  lastDayOfMonth,
  markingDeadline,
  today,
} from "@/lib/commission";
import { InputError, isUniqueViolation, isUuid } from "./errors";
import { decrypt } from "./secrets";

// checkOutReported() from src/lib/commission.ts, in SQL: the booking system
// reported that the guest checked out, which wins over the hotel's mark.
export const checkOutReportedSql = () =>
  sql`(${bookings.status} = 'checked_out' and ${bookings.source} not in ('manual', 'email'))`;

// The bookings a month's bill takes in: approved by the month's end, not
// billed before, and not marked by the hotel in a monthly check, unless the
// booking system reported the check-out. Where the
// hotel got a list for the month, only the bookings on it: one that came in
// after the list waits for next month's. The list on the 1st comes from here
// too, so it shows what the bill on the 8th would take in.
export function dueForBill(db: Db, month: string, hotelId?: string) {
  const marked = db
    .select({ one: sql`1` })
    .from(monthlyCheckBookings)
    .where(and(eq(monthlyCheckBookings.bookingId, bookings.id), isNotNull(monthlyCheckBookings.mark)));
  const listMade = db
    .select({ one: sql`1` })
    .from(monthlyChecks)
    .where(and(eq(monthlyChecks.hotelId, bookings.hotelId), eq(monthlyChecks.month, month)));
  const onList = db
    .select({ one: sql`1` })
    .from(monthlyCheckBookings)
    .innerJoin(monthlyChecks, eq(monthlyChecks.id, monthlyCheckBookings.checkId))
    .where(and(eq(monthlyCheckBookings.bookingId, bookings.id), eq(monthlyChecks.month, month)));
  return db
    .select({
      bookingId: bookings.id,
      hotelId: bookings.hotelId,
      hotelName: hotels.name,
      creatorId: links.creatorId,
      creatorName: creators.name,
      currency: bookings.currency,
      checkOut: bookings.checkOut,
      roomCents: sql<number>`greatest(${bookings.amountCents} - ${bookings.extrasCents}, 0)`.mapWith(Number),
      commissionBps: hotels.commissionBps,
      creatorBps: hotels.creatorBps,
    })
    .from(bookings)
    .innerJoin(codes, eq(codes.id, bookings.codeId))
    .innerJoin(links, eq(links.id, codes.linkId))
    .innerJoin(creators, eq(creators.id, links.creatorId))
    .innerJoin(hotels, eq(hotels.id, bookings.hotelId))
    .leftJoin(commissions, eq(commissions.bookingId, bookings.id))
    .where(
      and(
        hotelId === undefined ? undefined : eq(bookings.hotelId, hotelId),
        isNull(commissions.bookingId),
        inArray(bookings.status, ["confirmed", "checked_out"]),
        // Approved by the month's end.
        lte(bookings.checkOut, addDays(lastDayOfMonth(month), -approvalDays)),
        or(checkOutReportedSql(), notExists(marked)),
        or(notExists(listMade), exists(onList)),
      ),
    )
    .orderBy(asc(bookings.checkOut));
}

// Bills a month, once it's over: one invoice per hotel and one payout per
// creator, for every commission approved by the month's end and not billed
// before. A commission approved late, for example after a late booking
// update, goes on the next month's. Each commission is fixed as it's billed.
// While hotels can still mark bookings for the month, it waits.
export async function billMonth(db: Db, month: string, onDay = today()) {
  if (!isMonth(month)) throw new InputError("Pick a month.");
  const lastDay = lastDayOfMonth(month);
  if (lastDay >= onDay) throw new InputError(`${formatMonth(month)} isn't over yet.`);
  const deadline = markingDeadline(month);
  if (onDay <= deadline) {
    const [check] = await db.select({ id: monthlyChecks.id }).from(monthlyChecks).where(eq(monthlyChecks.month, month)).limit(1);
    if (check) {
      throw new InputError(
        `Hotels can mark ${formatMonth(month)}'s bookings until ${formatDay(deadline)}. Bill it after that.`,
      );
    }
  }

  try {
    return await db.transaction(async (tx) => {
      await tx.insert(billedMonths).values({ month });
      const due = await dueForBill(tx, month);
      const lines = due.map((line) => ({ ...line, ...commissionCents(line.roomCents, line) }));

      const invoiceIds = new Map<string, string>();
      const byHotel = totals(lines, (line) => `${line.hotelName} ${line.hotelId} ${line.currency}`, (line) => line.commissionCents);
      for (const [key, { line, total }] of byHotel) {
        const [invoice] = await tx
          .insert(invoices)
          .values({
            number: `CL-${month.replace("-", "")}-${invoiceIds.size + 1}`,
            hotelId: line.hotelId,
            month,
            currency: line.currency,
            totalCents: total,
          })
          .returning({ id: invoices.id });
        invoiceIds.set(key, invoice.id);
      }

      const payoutIds = new Map<string, string>();
      const byCreator = totals(lines, (line) => `${line.creatorName} ${line.creatorId} ${line.currency}`, (line) => line.creatorCents);
      for (const [key, { line, total }] of byCreator) {
        const [payout] = await tx
          .insert(payouts)
          .values({ creatorId: line.creatorId, month, currency: line.currency, totalCents: total })
          .returning({ id: payouts.id });
        payoutIds.set(key, payout.id);
      }

      if (lines.length > 0) {
        await tx.insert(commissions).values(
          lines.map((line) => ({
            bookingId: line.bookingId,
            invoiceId: invoiceIds.get(`${line.hotelName} ${line.hotelId} ${line.currency}`) ?? "",
            payoutId: payoutIds.get(`${line.creatorName} ${line.creatorId} ${line.currency}`) ?? "",
            approvedOn: approvalDate(line.checkOut),
            roomCents: line.roomCents,
            commissionBps: line.commissionBps,
            creatorBps: line.creatorBps,
            commissionCents: line.commissionCents,
            creatorCents: line.creatorCents,
          })),
        );
      }
      return { invoices: invoiceIds.size, payouts: payoutIds.size };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new InputError(`${formatMonth(month)} is already billed.`);
    throw error;
  }
}

// Groups lines by key, in key order, with the sum of each group's amounts.
function totals<T>(lines: T[], key: (line: T) => string, amount: (line: T) => number) {
  const groups = new Map<string, { line: T; total: number }>();
  for (const line of lines) {
    const group = groups.get(key(line)) ?? { line, total: 0 };
    group.total += amount(line);
    groups.set(key(line), group);
  }
  return new Map([...groups].sort(([a], [b]) => a.localeCompare(b)));
}

export async function listBilledMonths(db: Db) {
  return db.select().from(billedMonths).orderBy(desc(billedMonths.month));
}

export async function listInvoices(db: Db) {
  return db
    .select({ ...getTableColumns(invoices), hotelName: hotels.name })
    .from(invoices)
    .innerJoin(hotels, eq(hotels.id, invoices.hotelId))
    .orderBy(desc(invoices.month), asc(hotels.name), asc(invoices.currency));
}

export async function listPayouts(db: Db) {
  return db
    .select({
      ...getTableColumns(payouts),
      creatorName: creators.name,
      hasPayoutDetails: sql<boolean>`${creators.payoutDetails} is not null`.mapWith(Boolean),
    })
    .from(payouts)
    .innerJoin(creators, eq(creators.id, payouts.creatorId))
    .orderBy(desc(payouts.month), asc(creators.name), asc(payouts.currency));
}

export async function getInvoice(db: Db, id: string) {
  if (!isUuid(id)) return null;
  const [invoice] = await db
    .select({ ...getTableColumns(invoices), hotelName: hotels.name })
    .from(invoices)
    .innerJoin(hotels, eq(hotels.id, invoices.hotelId))
    .where(eq(invoices.id, id));
  if (!invoice) return null;
  const lines = await db
    .select({
      reference: bookings.reference,
      checkIn: bookings.checkIn,
      checkOut: bookings.checkOut,
      creatorName: creators.name,
      ...getTableColumns(commissions),
    })
    .from(commissions)
    .innerJoin(bookings, eq(bookings.id, commissions.bookingId))
    .innerJoin(payouts, eq(payouts.id, commissions.payoutId))
    .innerJoin(creators, eq(creators.id, payouts.creatorId))
    .where(eq(commissions.invoiceId, invoice.id))
    .orderBy(asc(bookings.checkOut), asc(bookings.reference));
  return { ...invoice, lines };
}

// A payout with the creator's payout details, for the admin to pay it.
export async function getPayout(db: Db, id: string) {
  if (!isUuid(id)) return null;
  const [payout] = await db
    .select({ ...getTableColumns(payouts), creatorName: creators.name, payoutDetails: creators.payoutDetails })
    .from(payouts)
    .innerJoin(creators, eq(creators.id, payouts.creatorId))
    .where(eq(payouts.id, id));
  if (!payout) return null;
  // The creator sees where they earned, but not the guests' booking references.
  const lines = await db
    .select({
      hotelName: hotels.name,
      checkIn: bookings.checkIn,
      checkOut: bookings.checkOut,
      ...getTableColumns(commissions),
    })
    .from(commissions)
    .innerJoin(bookings, eq(bookings.id, commissions.bookingId))
    .innerJoin(invoices, eq(invoices.id, commissions.invoiceId))
    .innerJoin(hotels, eq(hotels.id, invoices.hotelId))
    .where(eq(commissions.payoutId, payout.id))
    .orderBy(asc(bookings.checkOut), asc(hotels.name));
  return { ...payout, payoutDetails: payout.payoutDetails && decrypt(payout.payoutDetails), lines };
}

export async function markInvoicePaid(db: Db, id: string) {
  if (!isUuid(id)) throw new InputError("That invoice doesn't exist.");
  await db
    .update(invoices)
    .set({ paidAt: new Date() })
    .where(and(eq(invoices.id, id), isNull(invoices.paidAt)));
}

export async function markPayoutPaid(db: Db, id: string) {
  if (!isUuid(id)) throw new InputError("That payout doesn't exist.");
  await db
    .update(payouts)
    .set({ paidAt: new Date() })
    .where(and(eq(payouts.id, id), isNull(payouts.paidAt)));
}

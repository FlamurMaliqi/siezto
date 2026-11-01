import { expect, it } from "vitest";
import {
  addDays,
  approvalDate,
  commissionCents,
  earnsCommission,
  formatMonth,
  isMonth,
  lastDayOfMonth,
  monthBefore,
} from "./commission";

it("approves a commission 14 days after the check-out", () => {
  expect(approvalDate("2026-12-04")).toBe("2026-12-18");
  expect(approvalDate("2026-12-20")).toBe("2027-01-03");
});

it("only counts bookings that still have a code and weren't called off", () => {
  expect(earnsCommission({ status: "checked_out", hasCode: true })).toBe(true);
  expect(earnsCommission({ status: "confirmed", hasCode: true })).toBe(true);
  expect(earnsCommission({ status: "cancelled", hasCode: true })).toBe(false);
  expect(earnsCommission({ status: "no_show", hasCode: true })).toBe(false);
  expect(earnsCommission({ status: "checked_out", hasCode: false })).toBe(false);
});

it("works out the hotel's commission and the creator's part, to the cent", () => {
  expect(commissionCents(37800, { commissionBps: 1000, creatorBps: 800 })).toEqual({
    commissionCents: 3780,
    creatorCents: 3024,
  });
  expect(commissionCents(33333, { commissionBps: 850, creatorBps: 850 })).toEqual({
    commissionCents: 2833,
    creatorCents: 2833,
  });
});

it("knows where months end", () => {
  expect(lastDayOfMonth("2028-02")).toBe("2028-02-29");
  expect(lastDayOfMonth("2026-12")).toBe("2026-12-31");
  expect(monthBefore("2026-11-01")).toBe("2026-10");
  expect(monthBefore("2027-01-15")).toBe("2026-12");
  expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  expect(isMonth("2026-10")).toBe(true);
  expect(isMonth("2026-13")).toBe(false);
  expect(formatMonth("2026-10")).toBe("October 2026");
});

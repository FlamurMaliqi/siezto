import { expect, it } from "vitest";
import { formatBps, formatCents, parseAmountToCents, parsePercentToBps } from "./money";

it("reads amounts with a dot or a comma", () => {
  expect(parseAmountToCents("420")).toBe(42000);
  expect(parseAmountToCents("420.5")).toBe(42050);
  expect(parseAmountToCents(" 420,05 ")).toBe(42005);
  expect(parseAmountToCents("1.234,50")).toBeNull();
  expect(parseAmountToCents("-5")).toBeNull();
  expect(parseAmountToCents("12345678")).toBeNull();
});

it("reads percentages as basis points", () => {
  expect(parsePercentToBps("10")).toBe(1000);
  expect(parsePercentToBps("8.5")).toBe(850);
  expect(parsePercentToBps("abc")).toBeNull();
  expect(formatBps(850)).toBe("8.5%");
});

it("shows amounts in the booking's currency", () => {
  expect(formatCents(42050, "EUR")).toBe("€420.50");
  expect(formatCents(42050, "CHF")).toBe("CHF 420.50");
});

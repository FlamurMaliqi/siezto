import { expect, it } from "vitest";
import { normalizeCode, normalizeHandle, normalizeSlug, suggestCode, suggestSlug } from "./naming";

it("cleans up handles", () => {
  expect(normalizeHandle(" @Mia ")).toBe("mia");
  expect(normalizeHandle("sara-travels")).toBe("sara-travels");
  expect(normalizeHandle("m")).toBeNull();
  expect(normalizeHandle("sara travels")).toBeNull();
  expect(normalizeHandle("sara--travels")).toBeNull();
});

it("writes codes in capitals", () => {
  expect(normalizeCode(" mia10 ")).toBe("MIA10");
  expect(normalizeCode("MI")).toBeNull();
  expect(normalizeCode("MIA-10")).toBeNull();
  expect(normalizeCode("A".repeat(21))).toBeNull();
});

it("keeps the app's own paths out of links", () => {
  expect(normalizeSlug("Mia-Alpina")).toBe("mia-alpina");
  expect(normalizeSlug("admin")).toBeNull();
  expect(normalizeSlug("api")).toBeNull();
  expect(normalizeSlug("mia/alpina")).toBeNull();
});

it("suggests a code from the handle and the discount", () => {
  expect(suggestCode("mia", 10)).toBe("MIA10");
  expect(suggestCode("sara-travels", 15)).toBe("SARATRAVELS15");
  expect(suggestCode("a-very-long-creator-handle", 10)).toBe("AVERYLONGCREATORHA10");
});

it("suggests a link from the handle and the hotel", () => {
  expect(suggestSlug("mia", "Hôtel Alpina")).toBe("mia-hotel-alpina");
  expect(suggestSlug("mia", "  Seehof & Spa  ")).toBe("mia-seehof-spa");
  expect(suggestSlug("mia", "Ξενοδοχείο")).toBe("mia");
});

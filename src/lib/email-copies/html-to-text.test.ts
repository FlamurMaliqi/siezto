import { expect, it } from "vitest";
import { sampleEmails } from "@/dev/sample-booking-emails";
import { htmlToText } from "./html-to-text";

it("keeps each table row on one line and drops styles and tags", () => {
  const text = htmlToText(sampleEmails.siteMinderBooking.html ?? "");
  expect(text).toContain("Booking Reference | HA-1048372");
  expect(text).toContain("Room | Deluxe Double Room × 1, 2 adults, 3 nights");
  expect(text).toContain("Hotel Alpina · Dorfstrasse 12");
  expect(text).not.toMatch(/[<>]|padding|&\w+;/);
});

it("decodes numbered entities and keeps unknown ones", () => {
  expect(htmlToText("<p>Caf&#233; &#x20AC;12&nbsp;&amp; more &bogus;</p>")).toBe("Café €12 & more &bogus;");
});

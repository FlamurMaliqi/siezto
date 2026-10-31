import { describe, expect, it } from "vitest";
import { bookingSystems, isBookingSystem } from "./booking-systems";

describe("Vayada", () => {
  it("fills in the code on the hotel's booking page", () => {
    expect(bookingSystems.vayada.bookingLink("https://alpina.booking.vayada.com", "MIA10")).toBe(
      "https://alpina.booking.vayada.com/book?promoCode=MIA10",
    );
  });

  it("works on a hotel's own domain", () => {
    expect(bookingSystems.vayada.bookingLink("https://book.hotel-alpina.ch", "MIA10")).toBe(
      "https://book.hotel-alpina.ch/book?promoCode=MIA10",
    );
  });
});

it("knows which booking systems exist", () => {
  expect(isBookingSystem("vayada")).toBe(true);
  expect(isBookingSystem("toString")).toBe(false);
});

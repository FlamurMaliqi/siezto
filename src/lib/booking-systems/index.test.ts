import { describe, expect, it } from "vitest";
import { bookingSystems, connectorFor, connects, isBookingSystem } from ".";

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

  it("opens the booking page when there's no code", () => {
    expect(bookingSystems.vayada.bookingLink("https://alpina.booking.vayada.com", null)).toBe(
      "https://alpina.booking.vayada.com",
    );
  });
});

describe("another booking system", () => {
  it("fills in the code where the address says {code}", () => {
    expect(bookingSystems.other.bookingLink("https://hotel-alpina.ch/book?promo={code}", "MIA10")).toBe(
      "https://hotel-alpina.ch/book?promo=MIA10",
    );
    expect(bookingSystems.other.bookingLink("https://hotel-alpina.ch/%7Bcode%7D/book", "MIA10")).toBe(
      "https://hotel-alpina.ch/MIA10/book",
    );
  });

  it("opens the booking page as it is when there's nowhere to put the code", () => {
    expect(bookingSystems.other.bookingLink("https://hotel-alpina.ch/book", "MIA10")).toBe("https://hotel-alpina.ch/book");
    expect(bookingSystems.other.bookingLink("https://hotel-alpina.ch/book?promo={code}", null)).toBe(
      "https://hotel-alpina.ch/book?promo=",
    );
  });

  it("never connects", () => {
    expect(connects("other")).toBe(false);
    expect(connectorFor("other")).toBeNull();
  });
});

it("knows which booking systems exist", () => {
  expect(isBookingSystem("vayada")).toBe(true);
  expect(isBookingSystem("other")).toBe(true);
  expect(isBookingSystem("toString")).toBe(false);
  expect(connects("vayada")).toBe(true);
  expect(connects("toString")).toBe(false);
});

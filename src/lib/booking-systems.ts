// What Creator Links knows about each booking system a hotel can use. For
// now it only knows how to fill in the code on the booking page. Connecting,
// making codes and reading booking updates come with the Vayada connection
// (step 2 in docs/vayada-connection-plan.md), and Mews after that.
export const bookingSystems = {
  vayada: {
    label: "Vayada",
    // Vayada's booking page reads promoCode from the link and applies it.
    bookingLink(bookingPageUrl: string, code: string): string {
      const url = new URL("/book", bookingPageUrl);
      url.searchParams.set("promoCode", code);
      return url.toString();
    },
  },
} satisfies Record<string, { label: string; bookingLink(bookingPageUrl: string, code: string): string }>;

export type BookingSystem = keyof typeof bookingSystems;

export const bookingSystemNames = Object.keys(bookingSystems) as BookingSystem[];

export function isBookingSystem(value: string): value is BookingSystem {
  return Object.hasOwn(bookingSystems, value);
}

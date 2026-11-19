// Any booking system Creator Links can't connect to. The codes are made there
// by hand, and the bookings that use them are typed into the admin. If the
// booking page's address has {code} in it, like
// https://hotel-alpina.ch/book?promo={code}, the creator's link fills the code
// in there; otherwise the guest types it in.

// A browser may have turned the braces into %7B and %7D.
const codeSlot = /\{code\}|%7Bcode%7D/gi;

export const other = {
  label: "Other booking system",
  bookingLink(bookingPageUrl: string, code: string | null): string {
    return bookingPageUrl.replace(codeSlot, code ? encodeURIComponent(code) : "");
  },
  connector: null,
};

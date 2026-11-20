import type { EmailReading } from "@/lib/email-copies";

// Made-up booking emails in the style of SiteMinder and Cloudbeds, with what
// a careful reader finds in each. They aren't copies of real emails: Flamur
// gets real samples later. Tests use them with the pretend AI, and
// `npm run try-email-reader` checks the real AI against them.

export type SampleEmail = {
  from: string;
  guest: string;
  subject: string;
  text?: string;
  html?: string;
  reading: EmailReading;
};

const nothing = {
  reference: null,
  checkIn: null,
  checkOut: null,
  currency: null,
  roomPrice: null,
  extrasPrice: null,
  code: null,
  doubts: null,
};

function siteMinderHtml(rows: [string, string][], intro: string) {
  return `<!DOCTYPE html><html><head><title>Hotel Alpina</title><style>td { padding: 4px; }</style></head><body>
<table width="600"><tr><td><h2>Hotel Alpina</h2><p>${intro}</p></td></tr></table>
<table width="600">${rows.map(([label, value]) => `<tr><td><b>${label}</b></td><td>${value}</td></tr>`).join("\n")}</table>
<p>Hotel Alpina &middot; Dorfstrasse 12 &middot; 3920 Zermatt &middot; +41 27 000 00 00</p>
<p style="font-size:11px">Powered by SiteMinder</p></body></html>`;
}

export const siteMinderBooking: SampleEmail = {
  from: "Hotel Alpina <noreply@reservations.example-siteminder.com>",
  guest: "anna.keller@example.com",
  subject: "Booking Confirmation - Hotel Alpina - Booking Ref: HA-1048372",
  html: siteMinderHtml(
    [
      ["Booking Reference", "HA-1048372"],
      ["Guest", "Anna Keller"],
      ["Check-in", "Tue, 01 Dec 2026"],
      ["Check-out", "Fri, 04 Dec 2026"],
      ["Room", "Deluxe Double Room &times; 1, 2 adults, 3 nights"],
      ["Rate", "Creator Rate"],
      ["Promo Code", "MIA10"],
      ["Room Total", "EUR 378.00"],
      ["Extras", "Breakfast for 2, 3 days: EUR 45.00"],
      ["City Tax", "EUR 9.00 (paid at the hotel)"],
      ["Total", "EUR 432.00"],
    ],
    "Dear Anna Keller, thank you for booking with us. Your booking is confirmed.",
  ),
  reading: {
    kind: "new_booking",
    reference: "HA-1048372",
    checkIn: "2026-12-01",
    checkOut: "2026-12-04",
    currency: "EUR",
    roomPrice: 378,
    extrasPrice: 45,
    code: "MIA10",
    sure: true,
    doubts: null,
  },
};

export const siteMinderCancellation: SampleEmail = {
  from: "Hotel Alpina <noreply@reservations.example-siteminder.com>",
  guest: "anna.keller@example.com",
  subject: "Booking Cancellation - Hotel Alpina - Booking Ref: HA-1048372",
  html: siteMinderHtml(
    [
      ["Booking Reference", "HA-1048372"],
      ["Guest", "Anna Keller"],
      ["Check-in", "Tue, 01 Dec 2026"],
      ["Check-out", "Fri, 04 Dec 2026"],
      ["Status", "Cancelled"],
      ["Cancellation fee", "EUR 0.00"],
    ],
    "Dear Anna Keller, your booking has been cancelled as requested.",
  ),
  reading: {
    ...nothing,
    kind: "cancellation",
    reference: "HA-1048372",
    checkIn: "2026-12-01",
    checkOut: "2026-12-04",
    sure: true,
  },
};

// Two codes on one booking: a careful reader isn't sure which one counts.
export const siteMinderUnclear: SampleEmail = {
  from: "Hotel Alpina <noreply@reservations.example-siteminder.com>",
  guest: "ben.huber@example.com",
  subject: "Booking Confirmation - Hotel Alpina - Booking Ref: HA-1048399",
  html: siteMinderHtml(
    [
      ["Booking Reference", "HA-1048399"],
      ["Guest", "Ben Huber"],
      ["Check-in", "Sat, 12 Dec 2026"],
      ["Check-out", "Mon, 14 Dec 2026"],
      ["Room", "Standard Single Room &times; 1"],
      ["Promo Code", "MIA10, SARA15"],
      ["Room Total", "EUR 240.00"],
      ["Total", "EUR 240.00"],
    ],
    "Dear Ben Huber, thank you for booking with us.",
  ),
  reading: {
    kind: "new_booking",
    reference: "HA-1048399",
    checkIn: "2026-12-12",
    checkOut: "2026-12-14",
    currency: "EUR",
    roomPrice: 240,
    extrasPrice: 0,
    code: null,
    sure: false,
    doubts: "The email shows two promo codes, MIA10 and SARA15.",
  },
};

export const siteMinderInvoice: SampleEmail = {
  from: "SiteMinder Billing <billing@example-siteminder.com>",
  guest: "accounts@hotel-alpina.example",
  subject: "Your SiteMinder invoice for November 2026",
  text: "Hello Hotel Alpina,\n\nYour invoice INV-77120 for November 2026 is ready. Amount due: EUR 129.00.\n\nThank you,\nSiteMinder Billing",
  reading: { ...nothing, kind: "not_a_booking", sure: true },
};

export const cloudbedsBooking: SampleEmail = {
  from: "Seehof Lodge <reservations@example-cloudbeds.com>",
  guest: "chris.miller@example.com",
  subject: "Reservation Confirmation - Seehof Lodge - #5839201744",
  text: `Seehof Lodge
Reservation Confirmation

Hi Chris Miller,
Thank you for your reservation. We look forward to welcoming you.

Reservation Number: 5839201744
Check-In Date: 12/10/2026
Check-Out Date: 12/13/2026
Nights: 3
Guests: 2 Adults

Room Type: King Suite
Promotion Code: SARA15

Accommodation: $510.00
Add-ons: Airport parking - $40.00
Taxes and Fees: $61.20
Grand Total: $611.20 USD
Deposit Paid: $0.00

Seehof Lodge, 400 Lake Road, Lake Placid, NY`,
  reading: {
    kind: "new_booking",
    reference: "5839201744",
    checkIn: "2026-12-10",
    checkOut: "2026-12-13",
    currency: "USD",
    roomPrice: 510,
    extrasPrice: 40,
    code: "SARA15",
    sure: true,
    doubts: null,
  },
};

export const cloudbedsChange: SampleEmail = {
  from: "Seehof Lodge <reservations@example-cloudbeds.com>",
  guest: "chris.miller@example.com",
  subject: "Reservation Modified - Seehof Lodge - #5839201744",
  text: `Seehof Lodge
Your reservation has been modified.

Reservation Number: 5839201744
Check-In Date: 12/10/2026
Check-Out Date: 12/14/2026
Nights: 4

Room Type: King Suite
Promotion Code: SARA15

Accommodation: $680.00
Add-ons: Airport parking - $40.00
Grand Total: $801.60 USD`,
  reading: {
    kind: "change",
    reference: "5839201744",
    checkIn: "2026-12-10",
    checkOut: "2026-12-14",
    currency: "USD",
    roomPrice: 680,
    extrasPrice: 40,
    code: "SARA15",
    sure: true,
    doubts: null,
  },
};

// A booking without a creator's code, which Creator Links ignores.
export const cloudbedsWithoutCode: SampleEmail = {
  from: "Seehof Lodge <reservations@example-cloudbeds.com>",
  guest: "dana.ross@example.com",
  subject: "Reservation Confirmation - Seehof Lodge - #5839201801",
  text: `Seehof Lodge
Reservation Confirmation

Reservation Number: 5839201801
Check-In Date: 01/05/2027
Check-Out Date: 01/07/2027
Room Type: Queen Room
Accommodation: $300.00
Grand Total: $336.00 USD`,
  reading: {
    kind: "new_booking",
    reference: "5839201801",
    checkIn: "2027-01-05",
    checkOut: "2027-01-07",
    currency: "USD",
    roomPrice: 300,
    extrasPrice: 0,
    code: null,
    sure: true,
    doubts: null,
  },
};

export const sampleEmails = {
  siteMinderBooking,
  siteMinderCancellation,
  siteMinderUnclear,
  siteMinderInvoice,
  cloudbedsBooking,
  cloudbedsChange,
  cloudbedsWithoutCode,
};

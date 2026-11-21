// What each booking system's booking page looks like, so the finder can
// recognise it. The sources for every pattern are in
// docs/research/booking-system-finder.md; change both together.

// How Creator Links hears about a hotel's bookings, as on the sales page
// docs/research/booking-system-outreach.html.
export type Connection = "email-copies" | "pasted-key" | "own-connection" | "google-tag" | "app" | "by-hand";

export const connectionLabels: Record<Connection, string> = {
  "email-copies": "Email copies: the hotel adds our email address once.",
  "pasted-key": "Pasted key: the hotel pastes an API key.",
  "own-connection": "Our own connection: the hotel approves Creator Links once.",
  "google-tag": "Google tag: the hotel installs our tag through \"Sign in with Google\".",
  app: "App connection: the booking system has to approve our app first. Until then, the hotel sends us its creator bookings by hand.",
  "by-hand": "Ask whether the system can send booking email copies. If not, the hotel sends us its creator bookings by hand.",
};

// Where a booking page's address takes a discount code: a setting in the
// query (?promo=…), after the # (#promo=…), or after the # only when the page
// keeps its other settings there. `path` replaces the page's path first.
export type CodePlace = { param: string; in?: "query" | "hash" | "query-or-hash"; path?: string };

export type SystemSignature = {
  id: string;
  label: string;
  connects: Connection;
  // Set when the system has an app we've applied for, which replaces the
  // way above once the system approves it.
  later?: "app";
  // Booking page addresses, matched against the host, path and query, like
  // "be.synxis.com/?hotel=5678".
  bookingPages: RegExp[];
  // Code on a page that gives the system away when its booking page runs on
  // the hotel's own domain: script addresses, widget names.
  marks: RegExp[];
  // Where the system's own booking page takes a discount code.
  code?: CodePlace;
  // Where the hotel's own page takes it, when the system's booking engine
  // runs there and reads the code from the address.
  codeOnHotelSite?: CodePlace;
  // For systems that copy booking emails: where the hotel adds its copy
  // address, as the hotel's setup page says it. From the first version of the
  // sales page (docs/research/booking-system-outreach.html, 2026-11-19) and
  // docs/booking-email-copies.md; only SiteMinder's field name comes from its
  // own help pages. Check each with a real hotel.
  copyTo?: string;
};

export const systemSignatures: SystemSignature[] = [
  {
    id: "vayada",
    label: "Vayada",
    connects: "own-connection",
    bookingPages: [/^[a-z0-9-]+\.booking\.vayada\.com\//i],
    marks: [],
    code: { param: "promoCode", path: "/book" },
  },
  {
    id: "siteminder",
    // Little Hotelier's booking pages use the same addresses.
    label: "SiteMinder",
    connects: "email-copies",
    copyTo: 'In SiteMinder, paste it into the field "Reservation confirmation CC e-mail".',
    later: "app",
    bookingPages: [/^(www\.)?(direct-book|book-directonline)\.com\/properties\/[^/?]+/i, /^app\.thebookingbutton\.com\/properties\/[^/?]+/i],
    marks: [/widget\.siteminder\.com\//i],
    code: { param: "promotion_code" },
    codeOnHotelSite: { param: "promotion_code" },
  },
  {
    id: "little-hotelier",
    label: "Little Hotelier",
    connects: "email-copies",
    copyTo: "In Little Hotelier, add it to your property details, where booking emails go.",
    bookingPages: [/^app\.littlehotelier\.com\/properties\/[^/?]+/i],
    marks: [],
    code: { param: "promotion_code" },
  },
  {
    id: "cloudbeds",
    label: "Cloudbeds",
    connects: "email-copies",
    copyTo: "In Cloudbeds, add it as a notification recipient.",
    later: "app",
    bookingPages: [/^(hotels|us\d*)\.cloudbeds\.com\/([a-z]{2}(-[a-z]{2})?\/)?reservation\/\w+/i],
    marks: [/static1\.cloudbeds\.com\/booking-engine\//i, /<cb-(immersive-experience|book-now-button|property-date-picker)\b/i],
    code: { param: "promo", in: "hash" },
    codeOnHotelSite: { param: "promo" },
  },
  {
    id: "mews",
    label: "Mews",
    connects: "app",
    bookingPages: [/^(app\.mews\.com|(www\.)?mews\.li)\/distributor\/[0-9a-f-]{36}/i],
    marks: [/(api\.mews\.com|mews\.li)\/distributor\/distributor\.min\.js/i, /\bMews\.Distributor\s*\(/],
    code: { param: "mewsVoucherCode" },
  },
  {
    id: "beds24",
    label: "Beds24",
    connects: "email-copies",
    copyTo: "In Beds24, add it to the addresses that get booking notifications.",
    later: "app",
    bookingPages: [/^(www\.)?beds24\.com\/booking2?\.php\?/i],
    marks: [/media\.xmlcal\.com\/widget\//i, /beds24\.com\/include\/iframeresizer\//i],
    code: { param: "voucher" },
  },
  {
    id: "lodgify",
    label: "Lodgify",
    connects: "pasted-key",
    bookingPages: [/^checkout\.lodgify\.com\/[^/?]+/i],
    marks: [/<script[^>]+src=["']https:\/\/app\.lodgify\.com\//i, /id=["']lodgify-search-bar["']/i],
    code: { param: "promotion" },
  },
  {
    id: "guesty",
    label: "Guesty",
    connects: "pasted-key",
    bookingPages: [/^[a-z0-9-]+\.guestybookings\.com\//i],
    marks: [/\bGuestySearchBarWidget\b/, /guesty-frontend-production\//i, /id=["']guesty-be-root["']/i, /static\.guesty\.com\/ssrs\/booking-engine-page\//i],
  },
  {
    id: "hostaway",
    label: "Hostaway",
    connects: "pasted-key",
    bookingPages: [/^[a-z0-9_-]+\.holidayfuture\.com\//i],
    marks: [
      /id=["']hostaway-(booking|calendar)-widget["']/i,
      /\bhostawayCalendarWidget\b/,
      /(static-production-nextjs|bookingenginecdn(-2)?|booking-engine)\.hostaway\.com/i,
    ],
  },
  {
    id: "synxis",
    label: "SynXis",
    connects: "google-tag",
    bookingPages: [/^(be|gc)\.synxis\.com\//i],
    marks: [],
    code: { param: "Promo" },
  },
  {
    id: "d-edge",
    label: "D-EDGE",
    connects: "google-tag",
    bookingPages: [/^(www\.)?secure-hotel-booking\.com\/[^/?]+\/[^/?]+/i],
    marks: [/(widgets|cloudfront)\.secure-hotel-booking\.com\//i],
    code: { param: "promoCode" },
  },
  {
    id: "profitroom",
    label: "Profitroom",
    connects: "google-tag",
    bookingPages: [/^booking\.profitroom\.com\/[a-z]{2}\/[^/?]+/i, /^(www\.)?upperbooking\.com\/[a-z]{2}\/booking\/start\/[^/?]+/i],
    marks: [/open\.upperbooking\.com\/js\/Booking\.min\.js/i],
    code: { param: "codes" },
  },
  {
    id: "roomraccoon",
    label: "RoomRaccoon",
    connects: "google-tag",
    bookingPages: [/^booking\.roomraccoon\.(com|[a-z]{2}|co\.[a-z]{2})\/[^/?]+/i],
    marks: [],
    code: { param: "coupon" },
  },
  {
    id: "net-affinity",
    label: "Net Affinity",
    connects: "google-tag",
    bookingPages: [/^[a-z0-9.-]+\.netaffinity\.(net|com)\/(ibe|bookings)\b/i],
    marks: [/app\.netaffinity\.io\//i, /id=["']launchpad-(bookings|group|vouchers)["']/i],
  },
  {
    id: "webhotelier",
    label: "WebHotelier",
    connects: "app",
    bookingPages: [/^[a-z0-9-]+\.reserve-online\.net\//i],
    marks: [/cdn\.webhotelier\.net\//i],
    code: { param: "bkcode" },
    codeOnHotelSite: { param: "bkcode" },
  },
  {
    id: "hotelrunner",
    label: "HotelRunner",
    connects: "email-copies",
    copyTo: "In HotelRunner, add it to your contact emails, where booking emails go.",
    later: "app",
    // Websites HotelRunner hosts serve the booking page at /bv3/ on the hotel's own domain.
    bookingPages: [/^[a-z0-9-]+\.hotelrunner\.com\/bv3\b/i, /^[^/]+\/bv3\/search\b/i],
    marks: [/(cdn\d*|cdn-cms\d*|bv\d+)\.hotelrunner\.com\//i, /id=["']hr_search_widget["']/i],
    code: { param: "coupon_code" },
  },
  {
    id: "staah",
    label: "STAAH",
    connects: "email-copies",
    copyTo: "In STAAH, add it to the addresses that get reservation emails.",
    bookingPages: [/^(www\.)?swiftbook\.io\/inst\b/i, /^[a-z0-9-]+\.staah\.net\/(be|common-cgi)\//i],
    marks: [/settings\.swiftbook\.io\//i, /(static|homesweb)\.staah\.net\//i],
    code: { param: "promoCode", in: "query-or-hash" },
  },
  {
    id: "rms",
    label: "RMS",
    connects: "email-copies",
    copyTo: "In RMS, add it to the addresses that get booking notifications.",
    later: "app",
    bookingPages: [/^(ibe|bookings)\d*\.rmscloud\.com\/[^/?]+/i],
    marks: [],
    code: { param: "Pc" },
  },
  {
    id: "guestline",
    label: "Guestline",
    connects: "email-copies",
    copyTo: "In Guestline, add it to the addresses that get booking notifications.",
    bookingPages: [/^booking\.[a-z]{2}\.guestline\.app\/[^/?]+/i, /^[a-z0-9-]+\.dbm\.guestline\.net\//i],
    marks: [/gxptag\.guestline\.net\//i, /\bdata-guestline-(redirect|form)\b/i],
    code: { param: "promoCode" },
  },
  {
    // Apaleo has no booking page of its own; its hotels use another
    // system's, which the finder usually recognises instead.
    id: "apaleo",
    label: "Apaleo",
    connects: "app",
    bookingPages: [],
    marks: [/\b(api|identity)\.apaleo\.com\b/i, /ibe-server\.myibe\.com\/apaleo\b/i],
  },
];

// The system with this id, or null.
export function systemById(id: string): SystemSignature | null {
  return systemSignatures.find((system) => system.id === id) ?? null;
}

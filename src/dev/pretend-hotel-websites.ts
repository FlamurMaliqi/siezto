import type { Fetcher } from "@/lib/booking-system-finder/find";

// Made-up hotel websites for the booking-system finder's tests, so they never
// touch a real one. `fetch` answers like the internet would and remembers
// every request.

export type PretendPage =
  | string
  | { redirect: string; status?: number }
  | { status: number }
  | { contentType: string; body: string };

export function pretendWebsites(pages: Record<string, PretendPage>) {
  const requests: { url: string; headers: Headers }[] = [];
  const fetch: Fetcher = async (url, init) => {
    requests.push({ url, headers: new Headers(init.headers) });
    const page = pages[url];
    // A website that doesn't exist.
    if (page === undefined) throw new TypeError("fetch failed");
    if (typeof page === "string") return new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } });
    if ("redirect" in page) return new Response(null, { status: page.status ?? 302, headers: { location: page.redirect } });
    if ("contentType" in page) return new Response(page.body, { headers: { "content-type": page.contentType } });
    return new Response("Not here", { status: page.status, headers: { "content-type": "text/html" } });
  };
  return { fetch, requests, urls: () => requests.map((request) => request.url) };
}

export function webPage(body: string, head = ""): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Hotel Alpina</title>${head}</head><body>
<nav><a href="/">Home</a> <a href="/rooms">Rooms</a> <a href="https://www.facebook.com/hotelalpina">Facebook</a></nav>
${body}
<footer><a href="mailto:hello@hotel-alpina.ch">hello@hotel-alpina.ch</a></footer>
</body></html>`;
}

// A made-up booking page address for each booking system, shaped like the
// real ones in docs/research/booking-system-finder.md.
export const exampleBookingPages: Record<string, string> = {
  vayada: "https://alpina.booking.vayada.com/",
  siteminder: "https://direct-book.com/properties/hotelalpinadirect",
  "little-hotelier": "https://app.littlehotelier.com/properties/hotelalpinadirect",
  cloudbeds: "https://hotels.cloudbeds.com/reservation/AbC123",
  mews: "https://app.mews.com/distributor/6f010f09-b418-404e-b984-9c2de2035da9",
  beds24: "https://beds24.com/booking2.php?propid=2047",
  lodgify: "https://checkout.lodgify.com/hotel-alpina/123456/reservation",
  guesty: "https://hotel-alpina.guestybookings.com/en/properties",
  hostaway: "https://102433_1.holidayfuture.com/all-listings",
  synxis: "https://be.synxis.com/?chain=1234&hotel=5678",
  "d-edge": "https://www.secure-hotel-booking.com/d-edge/Hotel-Alpina/2A7C/en/",
  profitroom: "https://booking.profitroom.com/en/hotelalpina/start",
  roomraccoon: "https://booking.roomraccoon.com/hotel-alpina/en/",
  "net-affinity": "https://hotel-alpina.m.netaffinity.com/bookings/checkavailability",
  webhotelier: "https://hotelalpina.reserve-online.net/",
  hotelrunner: "https://hotel-alpina.hotelrunner.com/bv3/search",
  staah: "https://www.swiftbook.io/inst/#home?propertyId=462MjR45EBaVSsk3qtZ5lRTkSxc3E=&JDRN=Y",
  rms: "https://ibe12.rmscloud.com/14837/53",
  guestline: "https://booking.eu.guestline.app/ALPINA/availability?hotel=ALPINA",
};

// A made-up booking widget for each system the finder knows by its code, as
// a hotel would paste it into its own booking page.
export const exampleWidgets: Record<string, string> = {
  siteminder: `<script src="https://widget.siteminder.com/ibe.min.js"></script>
<div class="ibe" data-region="emea" data-channelcode="hotelalpinadirect" data-widget="embed"></div>`,
  cloudbeds: `<script src="https://static1.cloudbeds.com/booking-engine/latest/loader.js" data-entry="immersive"></script>
<cb-immersive-experience property-code="AbC123"></cb-immersive-experience>`,
  mews: `<script src="https://api.mews.com/distributor/distributor.min.js"></script>
<script>Mews.Distributor({ configurationIds: ["6f010f09-b418-404e-b984-9c2de2035da9"], openElements: ".distributor-open" });</script>`,
  beds24: `<script src="https://media.xmlcal.com/widget/1.00/js/bookWidget.min.js"></script>
<div id="bookWidget-1-2047"></div>
<script>$("#bookWidget-1-2047").bookWidget({ propid: 2047, formAction: "https://beds24.com/booking.php", widgetType: "BookingStrip" });</script>`,
  lodgify: `<div id="lodgify-search-bar" data-website-id="123" data-language-code="en"></div>
<script src="https://app.lodgify.com/portable-search-bar/stable/renderPortableSearchBar.js"></script>`,
  guesty: `<div id="search-widget_IO312PWQ"></div>
<script src="https://s3.amazonaws.com/guesty-frontend-production/search-bar-production.js"></script>
<script>window.GuestySearchBarWidget.create({ siteUrl: "hotel-alpina.guestybookings.com" });</script>`,
  hostaway: `<div id="hostaway-booking-widget"></div>
<script src="https://d2q3n06xhbi0am.cloudfront.net/widget.js"></script>
<script>window.searchBar({ baseUrl: "https://book.hotel-alpina.ch" });</script>`,
  "d-edge": `<iframe src="https://widgets.secure-hotel-booking.com/Hotel-Alpina/2A7C/1234/en/BestPrice/"></iframe>`,
  profitroom: `<script id="ubs" src="//open.upperbooking.com/js/Booking.min.js?locale=en&amp;site=hotelalpina"></script>
<a href="#" onclick="Booking.Open(); return false;">Book now</a>`,
  "net-affinity": `<div id="launchpad-bookings" data-system-code="ALPINAIBE01" data-channel-id="507"></div>
<script src="https://app.netaffinity.io/launchpad.min.js"></script>`,
  webhotelier: `<link rel="stylesheet" href="https://cdn.webhotelier.net/css/booking.css">
<form><input name="voucher"><button>Search</button></form>`,
  hotelrunner: `<div id="hr_search_widget"></div>
<script src="https://cdn1.hotelrunner.com/assets/widgets.booknow-3f2a1c.js"></script>`,
  staah: `<script src="https://settings.swiftbook.io/displaywidget/preview/booking-service.min.js?propertyId=462MjR45&amp;scriptId=1"></script>`,
  guestline: `<script id="guestline-tag" data-group-id="ALPINA" async src="https://gxptag.guestline.net/static/js/tag.js"></script>
<a href="#" data-guestline-redirect="true" data-hotel-id="ALPINA">Book now</a>`,
  // A booking page a hotel had built on Apaleo's API.
  apaleo: `<script>fetch("https://api.apaleo.com/booking/v1/offers?propertyId=ALP&arrival=2026-12-01&departure=2026-12-03&adults=2");</script>`,
};

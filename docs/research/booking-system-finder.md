# Booking-system finder: what each booking page looks like

Researched on 2026-11-19 and 20 for CRE-9, from public sources only: vendor docs, vendor scripts, and a few public hotel pages. No accounts were made, nothing was logged in to, and nothing was booked. The finder's code is `src/lib/booking-system-finder/`. Its patterns are in `systems.ts`; change this note and that file together.

## How the finder works

1. It opens the hotel's home page.
2. It looks at every link, form, frame and address in the page's code.
3. If one is a booking system's booking page, that's the answer. The finder doesn't open the booking system's own page: its address is enough.
4. If not, it follows the Book button (links with words like Book, Reserve, Buchen, Prenota) to at most two more pages, and does the same there.
5. If a page only has a booking system's widget code on it (a script or a tag), that page is the hotel's own booking page.

How sure it is:

- **Sure:** a booking page address was found.
- **Fairly sure:** a page behind the Book button has the system's widget code on it.
- **A guess:** only the home page has the system's code, or two systems showed up.

Being polite: one hotel at a time, when someone asks; at most 3 pages and 6 requests in total, redirects included; 5 seconds per request; only the first 1.5 MB of a page; and a clear user agent, `CreatorLinksBookingFinder/1.0 (looks up one hotel's booking page when the hotel asks)`. It never opens addresses inside a network (IP addresses, `localhost`, other ports, names that point to private addresses).

Live check on 2026-11-20, one request each: hotelzephyrsf.com → SynXis, vilniuscityhotel.com → D-EDGE, bulkeleyhotel.co.uk → Guestline (sure); kasprowy.pl → Profitroom (a guess, because its Book button is JavaScript with no address).

## Summary

"Code in the address" is where the booking page takes a discount code, so the creator's link fills it in. `{code}` marks the spot.

| System | Booking page address | Code in the address | Source of the code | Connects |
|---|---|---|---|---|
| Vayada | `<hotel>.booking.vayada.com` | `/book?promoCode={code}` | Vayada (planning notes) | Our own connection |
| SiteMinder | `direct-book.com/properties/<code>`, `book-directonline.com/properties/<code>` | `?promotion_code={code}` | Vendor doc | Email copies, app later |
| Little Hotelier | the same as SiteMinder; old links `app.littlehotelier.com/properties/<code>` | `?promotion_code={code}` | Vendor doc | Email copies |
| Cloudbeds | `hotels.cloudbeds.com/reservation/<code>` | `#promo={code}` (after the #) | Vendor doc | Email copies, app later |
| Mews | `app.mews.com/distributor/<id>` | `?mewsVoucherCode={code}` | Vendor doc | App |
| Beds24 | `beds24.com/booking2.php?propid=<n>` | `&voucher={code}` | Vendor doc | Email copies, app later |
| Lodgify | `checkout.lodgify.com/<site>/<rental>/reservation` | `?promotion={code}` | Vendor doc | Pasted key |
| Guesty | `<name>.guestybookings.com` | none: the guest types it | Vendor doc | Pasted key |
| Hostaway | `<name>.holidayfuture.com` | none: the guest types it | Vendor doc | Pasted key |
| SynXis | `be.synxis.com/?hotel=<id>&chain=<id>` | `&Promo={code}` | Vendor doc | Google tag |
| D-EDGE | `www.secure-hotel-booking.com/<group>/<Hotel-Name>/<code>/<lang>/` | `?promoCode={code}` | Vendor script only, untested | Google tag |
| Profitroom | `booking.profitroom.com/<lang>/<siteKey>/` | `?codes={code}` | Vendor script only, untested | Google tag |
| RoomRaccoon | `booking.roomraccoon.com/<hotel>/<lang>/` | `?coupon={code}` | Vendor doc | Google tag |
| Net Affinity | the hotel's own `/bookings` page | none yet (see below) | – | Google tag |
| WebHotelier | `<hotel>.reserve-online.net` | `?bkcode={code}` | Vendor doc | App |
| HotelRunner | `<hotel>.hotelrunner.com/bv3/search` | `?coupon_code={code}` | Hotels' own links, not in docs | Email copies, app later |
| STAAH | `www.swiftbook.io/inst/#home?propertyId=<id>` | `&promoCode={code}` (after the #) | Hotels' own links, not in docs | Email copies |
| RMS | `ibe<N>.rmscloud.com/<id>/<agent>` | `?Pc={code}` | Vendor doc, old addresses only | Email copies, app later |
| Guestline | `booking.eu.guestline.app/<SITE>/availability?hotel=<HOTEL>` | `&promoCode={code}` | Vendor doc | Email copies |
| Apaleo | none of its own | depends on the booking engine | – | App |

"Connects" follows the sales page (`booking-system-outreach.html`) and docs/strategy.md: systems with both an email copy and an app use email copies until their app is approved.

## What the finder can't see

- **SiteMinder and Little Hotelier** share the same booking pages. Only an old `app.littlehotelier.com` link tells Little Hotelier apart. Otherwise the finder says SiteMinder. Both connect with email copies, so the setup is the same.
- **Apaleo** has no booking page. Its hotels use another system's booking engine (SiteMinder, D-EDGE, seekda and others in Apaleo's app store), and the finder recognises that one. It only says Apaleo when a booking page calls Apaleo's API from the browser.
- **Booking pages on the hotel's own domain** with no vendor code on them, such as white-label RoomRaccoon, private-label Beds24, or Guesty and Hostaway on a custom domain. Checking the domain's DNS alias would find them (Beds24 → `admin.beds24.com`, Guesty → `<name>.guestybookings.com`, Hostaway → `proxy.holidayfuture.com`); the finder doesn't do that yet.
- **Book buttons that are JavaScript with no address** (Profitroom, Guestline's popup, Mews' widget). The finder recognises the system from its script, but can't always give the booking page.
- **Sites that refuse servers**: Lodgify-built sites (`<name>.lodgify.com`) and RoomRaccoon booking pages answer plain requests with a Cloudflare challenge (403). Their addresses are still recognised from links on the hotel's site.
- **Old addresses**: some hotel sites still link to Guestline's old `<site>.dbm.guestline.net`, which no longer works, and the finder reports it as the booking page. TheBookingButton, `app.littlehotelier.com` and `gc.synxis.com` still redirect to the new pages.
- **Wrappers**: some groups send the Book button through their own redirect first, like Preferred Hotels' `phgsecure.com/IBE/bookingRedirect.ashx`. The finder follows redirects, so it usually still gets there.

Every code parameter should be tried once with a real test booking before a hotel relies on it, especially the ones marked "untested" or "not in docs".

## Per system

### Vayada

- Booking page: `<hotel>.booking.vayada.com`, or the hotel's own domain. The page reads `promoCode` from `/book?promoCode=…` and applies it. Sources: docs/planning-notes-2026-10-30.md and docs/vayada-connection-plan.md (checked against Vayada's booking page on 2026-10-30), and `src/lib/booking-systems/vayada.ts`.
- Signs on the hotel's site: not researched, because Vayada's code needs Flamur's approval first. So a Vayada page on the hotel's own domain isn't recognised yet.

### SiteMinder (formerly TheBookingButton)

- Booking page: `https://direct-book.com/properties/<channelcode>` (Europe, the Americas, Africa, Middle East) and `https://book-directonline.com/properties/<channelcode>` (Asia-Pacific). Old `app.thebookingbutton.com/properties/<code>` links redirect to direct-book.com. [vendor doc](https://help-platform.siteminder.com/en/articles/8682982-integrating-your-booking-engine-with-your-website-faqs)
- Signs: script `https://widget.siteminder.com/ibe.min.js` and `<div class="ibe" data-region="…" data-channelcode="…">`. The embedded engine reads settings from the hotel page's own address. [vendor guide (PDF)](https://downloads.littlehotelier.com/en/little-hotelier-website-integration-guide_sync.pdf)
- Code: `?promotion_code=winterspecial`. [vendor doc](https://help-platform.siteminder.com/en/articles/8674053-create-a-url-for-a-promotion-code) The page's own script also reads `promocode` and `campaign`. Real example: `direct-book.com/properties/WesternInnSanDiegodirect?promotion_code=HOXSEY`.

### Little Hotelier

- The same hosts, path and widget as SiteMinder. [vendor doc](https://help-platform.littlehotelier.com/en/articles/10863543-link-your-booking-engine-with-your-property-s-website), [vendor guide (PDF)](https://downloads.littlehotelier.com/en/little-hotelier-website-integration-guide_sync.pdf)
- Old links: `app.littlehotelier.com/properties/<code>` redirect to direct-book.com (public hotel page).
- Code: `promotion_code`, from the same guide.

### Cloudbeds

- Booking page: `https://hotels.cloudbeds.com/reservation/<code>`, also with a language, like `/en/reservation/<code>`. A second host, `us2.cloudbeds.com/reservation/<code>`, was seen on a hotel page. [vendor doc](https://myfrontdesk.cloudbeds.com/hc/en-us/articles/115004684433-How-to-redirect-your-guests-to-a-particular-room-type-and-or-rate-plan-in-Cloudbeds-PMS)
- Signs ("Immersive Experience" on the hotel's own domain): script `static1.cloudbeds.com/booking-engine/latest/loader.js`, tags `<cb-immersive-experience>`, `<cb-book-now-button>` and `<cb-property-date-picker>`. [vendor doc](https://myfrontdesk.cloudbeds.com/hc/en-us/articles/32048321731739-Cloudbeds-Booking-Engine-Immersive-Experience-2-0-Everything-you-need-to-know), [vendor doc](https://myfrontdesk.cloudbeds.com/hc/en-us/articles/41401465418523-Single-Property-Calendar-Date-Picker-Embed)
- Code: after the #, `#promo=<rate plan name>`, on hotels.cloudbeds.com; case-sensitive. On an Immersive page on the hotel's own domain, it's `?promo=` instead. Same two sources.

### Mews

- Booking page: `https://app.mews.com/distributor/<configuration id>`. The old `mews.li` stopped working in May 2024. Hotels can't put the standalone page on their own domain; they use the widget. [vendor doc](https://docs.mews.com/booking-engine-guide/booking-engine-standalone/getting-started.md), [vendor doc](https://docs.mews.com/booking-engine-guide/faq/mews-li-migration), [Mews community](https://community.mews.com/how-do-i-2/mews-ibe-on-own-domain-without-widget-244)
- Signs: script `https://api.mews.com/distributor/distributor.min.js` and `Mews.Distributor({...})`. [vendor doc](https://docs.mews.com/booking-engine-guide/booking-engine-widget/getting-started.md)
- Code: `?mewsVoucherCode=…` on the standalone page. [vendor doc](https://docs.mews.com/booking-engine-guide/booking-engine-standalone/deeplinks) The widget takes a code only through its script (`setVoucherCode`), not from the address. [vendor doc](https://docs.mews.com/booking-engine-guide/booking-engine-widget/reference.md)

### Beds24

- Booking page: `https://beds24.com/booking2.php?propid=<n>`, or the older `booking.php`; `ownerid` or `roomid` instead of `propid`. Paid "Private Label" puts it on the hotel's own domain through a DNS alias to `admin.beds24.com`. [vendor doc](https://wiki.beds24.com/index.php/Category:Developers), [vendor doc](https://wiki.beds24.com/index.php/Private_Label)
- Signs: script `media.xmlcal.com/widget/1.00/js/bookWidget.min.js` and `beds24.com/include/iframeresizer/…`. [vendor doc](https://wiki.beds24.com/index.php/Category:Widgets), [vendor doc](https://wiki.beds24.com/index.php/Iframe_Resizing)
- Code: `&voucher=…` ("Pre populates the discount voucher code"). Also `referer=…`, stored with each booking. [vendor doc](https://wiki.beds24.com/index.php/Category:Developers), [vendor doc](https://wiki.beds24.com/index.php/Category:Discounts)

### Lodgify

- Booking page: always `https://checkout.lodgify.com/<website name>/<rental id>/reservation`, even when the website is on the owner's own domain. [vendor doc](https://help.lodgify.com/hc/en-us/articles/360002852514), [vendor doc](https://help.lodgify.com/hc/en-us/articles/360008062254-Create-an-affiliate-program)
- Signs: widget scripts from `https://app.lodgify.com/`, `#lodgify-search-bar`, `data-checkout-page-url`. [Lodgify's WordPress plugin](https://wordpress.org/plugins/lodgify-booking-engine)
- Code: `?promotion=…`, which Lodgify documents for an affiliate program that pays partners commission. Codes are case-sensitive, at most 15 characters. [vendor doc](https://help.lodgify.com/hc/en-us/articles/360008062254-Create-an-affiliate-program), [vendor doc](https://help.lodgify.com/hc/en-us/articles/360002853394-Configure-promotions)

### Guesty

- Booking page: `https://<name>.guestybookings.com/en/properties`, or the owner's domain through a DNS alias to it. [vendor doc](https://help.guesty.com/hc/en-gb/articles/32237071010461-Promoting-your-Guesty-Booking-Engine-using-links), [vendor doc](https://help.guesty.com/hc/en-gb/articles/9363657381277)
- Signs: `GuestySearchBarWidget` and scripts from `s3.amazonaws.com/guesty-frontend-production/` [vendor doc](https://help.guesty.com/hc/en-gb/articles/9365858646429); on the booking page, `id="guesty-be-root"` and `static.guesty.com/ssrs/booking-engine-page/` (public page).
- Code: not documented. The guest types it in. (Also in the CRE-25 research, `docs/research/guesty.md` on its branch.)

### Hostaway

- Booking page: `<name>.holidayfuture.com`, sometimes an account number like `102433_1.holidayfuture.com`, or the owner's domain through a DNS alias to `proxy.holidayfuture.com`. [vendor doc](https://support.hostaway.com/hc/en-us/articles/1260802545450), [vendor doc](https://support.hostaway.com/hc/en-us/articles/56334241402139)
- Signs: `#hostaway-booking-widget`, `#hostaway-calendar-widget`, `hostawayCalendarWidget` [vendor doc](https://support.hostaway.com/hc/en-us/articles/9521197987995); on the booking site, assets from `static-production-nextjs.hostaway.com` and `bookingenginecdn.hostaway.com` (public page).
- Code: not documented; the guest types it at checkout. [vendor doc](https://support.hostaway.com/hc/en-us/articles/360051963433) (Also in the CRE-26 research, `docs/research/hostaway.md` on its branch.)

### SynXis (Sabre)

- Booking page: `https://be.synxis.com/?Hotel=<id>&Chain=<id>`. The old `gc.synxis.com/rez.aspx?Hotel=…&Chain=…` redirects there. [Sabre's linking guide (PDF, 2018)](https://www.preferrednet.net/media/1291639/synxis-be-linking-designer.pdf); real example: hotelzephyrsf.com links to `be.synxis.com/?hotel=64626`.
- Signs: no SynXis script on hotel sites; plain links and forms.
- Code: `&Promo=FALL`. The same field also takes company codes; `Group=` and `Rate=` are related. Same guide.

### D-EDGE (formerly Availpro)

- Booking page: `https://www.secure-hotel-booking.com/d-edge/<Hotel-Name>/<code>/<lang>/`; older shapes use `/smart/` or no group. [vendor page](https://www.secure-hotel-booking.com/); real example: vilniuscityhotel.com.
- Signs: frames from `widgets.secure-hotel-booking.com`, assets from `cloudfront.secure-hotel-booking.com/d-edge/` (public page).
- Code: `?promoCode=…`. Seen only in the parameter list of D-EDGE's booking-page script; not in docs and untested.

### Profitroom

- Booking page: `https://booking.profitroom.com/<lang>/<siteKey>/…`. The widget's `upperbooking.com/<lang>/booking/start/<siteKey>` redirects there.
- Signs: `<script id="ubs" src="//open.upperbooking.com/js/Booking.min.js?…&site=<siteKey>">`; Book buttons call `Booking.Open(…)`. Public page: kasprowy.pl.
- Code: `?codes=…`. Profitroom's own script rewrites the old `promocode` and `PromoCode` to `codes`. [vendor script](https://open.upperbooking.com/js/Booking.min.js); not in docs and untested. Profitroom names promo codes in its booking engine: [vendor article](https://profitroom.com/articles/use-of-promo-code-offers-for-event-sales).

### RoomRaccoon

- Booking page: `https://booking.roomraccoon.com/<hotel>/<lang>/`; country domains like `booking.roomraccoon.pt` exist. Paid white-label puts it on the hotel's own domain. [vendor doc](https://contact.roomraccoon.com/en/support/solutions/articles/150000011827-how-to-customise-the-booking-engine-link), [vendor doc](https://contact.roomraccoon.com/en/support/solutions/articles/150000011618) (both now need a login; seen in the search index)
- Signs: none confirmed on hotel sites.
- Code: `?coupon=20DISCOUNT`, combined with `dateStart` and `dateEnd`. [vendor doc](https://contact.roomraccoon.com/en/support/solutions/articles/150000011573-using-discount-codes); archived real links use it too.

### Net Affinity

- Booking page: the hotel's own domain, usually `/bookings`, drawn by Net Affinity's script; Net Affinity's own hosts look like `<group>.host.demo.netaffinity.net/ibe/<code>` and the older `<hotel>.m.netaffinity.com/bookings/…`. [vendor doc](https://support.netaffinity.com/knowledge/booking-engine-url), [vendor doc](https://support.netaffinity.com/knowledge/how-to-get-your-marketing-links-from-your-booking-engine)
- Signs: script `https://app.netaffinity.io/launchpad.min.js` and `<div id="launchpad-bookings" data-system-code="…">`. Public pages: theaffinityhotel.com/bookings/, kilkeacastle.ie.
- Code: the vendor shows `#!/accommodation/packages?code=WINFAM` for a **package** code. [vendor doc](https://support.netaffinity.com/knowledge/how-to-create-a-package-url) Discount codes go into the same box, so it probably works for them too, but that isn't confirmed, so the finder gives no link with a code yet. [vendor doc](https://support.netaffinity.com/knowledge/how-to-set-up-a-discount)

### WebHotelier

- Booking page: `https://<hotel>.reserve-online.net/`, or a custom domain like `reserve.grecotel.com`. [vendor doc](https://docs.webhotelier.net/integration-site-start)
- Signs: assets from `cdn.webhotelier.net` (seen on both kinds). The search widget is an iframe to `/widgets/embed/`; framing the whole booking engine is forbidden. [vendor doc](https://docs.webhotelier.net/integration-widgets-avlsearch-overview)
- Code: `?bkcode=…` unlocks a hidden, code-protected rate, which matches our "creator rate". `?voucher=…` fills in a voucher instead. [vendor doc](https://docs.webhotelier.net/integration-site-bkcode), [vendor doc](https://docs.webhotelier.net/integration-site-voucher)

### HotelRunner

- Booking page: `https://<hotel>.hotelrunner.com/bv3/search`; websites HotelRunner hosts serve it at `/bv3/search` on the hotel's own domain. [vendor doc](https://support.hotelrunner.com/en/booking-engine-standard-button/); public pages: sbn-suite-hotel.hotelrunner.com, avicennahotel.com.
- Signs: `cdn1.hotelrunner.com/assets/widgets.booknow-….js`, `#hr_search_widget`, `bv5.hotelrunner.com` (public pages).
- Code: `?coupon_code=…`, seen in hotels' published links and in the search form itself, not in the docs. [vendor doc on coupons](https://support.hotelrunner.com/en/add-a-coupon-code/)

### STAAH (MAX)

- Booking page: `https://www.swiftbook.io/inst/#home?propertyId=<id>&JDRN=Y` (current), `https://staahmax.staah.net/be/index_be?propertyId=<id>&individual=true` (older), and `google.staah.net/common-cgi/…` for Google's free booking links. Public pages: theparksilang.com, seaspray.co.nz, chateauwindsor.com. [vendor doc](https://help-staah.theaccessgroup.com/en/articles/12178589-access-your-booking-engine-widget-and-link-in-staah)
- Signs: `settings.swiftbook.io/displaywidget/…`, `static.staah.net`, `homesweb.staah.net`.
- Code: `promoCode`, after the # on swiftbook.io and in the query on staah.net. Seen in a hotel site's own code; the vendor documents "fixed promo code links" without naming the setting. [vendor doc](https://help-staah.theaccessgroup.com/en/articles/15162898-create-fixed-promocode-link)
- `book-directonline.com` is SiteMinder's, not STAAH's.

### RMS

- Booking page: `https://ibe<N>.rmscloud.com/<id>/<agent>` (new), `https://bookings<N>.rmscloud.com/Search/Index/<id>/<agent>/` (being retired; redirects). No own domain documented. [vendor doc](https://support.rmscloud.com/hc/en-gb/articles/11798381400079), [vendor doc](https://support.rmscloud.com/hc/en-gb/articles/13053893489935)
- Signs: none; RMS has no widgets for the new booking engine. [vendor doc](https://support.rmscloud.com/hc/en-gb/articles/11921768135439)
- Code: `?Pc=…`, documented with old addresses only; untested on `ibe` addresses.

### Guestline (Direct Booking Manager)

- Booking page: `https://booking.eu.guestline.app/<SITE>/availability?hotel=<HOTEL>`. The old `<site>.dbm.guestline.net` moved in 2024 and its redirects are off. [vendor doc](https://help-guestline.theaccessgroup.com/en/articles/13117156-guestline-direct-booking-manager-create-a-deep-link-or-promotional-url)
- Signs: `<script id="guestline-tag" src="https://gxptag.guestline.net/static/js/tag.js">`, buttons with `data-guestline-redirect`, forms with `data-guestline-form`. [vendor doc](https://help-guestline.theaccessgroup.com/en/articles/13117160-guestline-direct-booking-manager-dbm-website-integration-guide); public page: bulkeleyhotel.co.uk.
- Code: `&promoCode=CODE`; it must match a "rate access code" in Guestline. Same deep-link doc.

### Apaleo

- No booking engine of its own; its docs explain how to build one on its API. [vendor doc](https://apaleo.dev/guides/business-cases/ibe/overview) `ibe.apaleo.com`, `booking.apaleo.com` and `book.apaleo.com` don't exist.
- Its hotels use booking engines from its app store, for example [IBE by Simultem](https://store.apaleo.com/apps/ibe-by-simultem), [myIBE](https://store.apaleo.com/apps/myibe) (connects through `ibe-server.myibe.com/apaleo`), [hotelmatrix](https://store.apaleo.com/apps/hotelmatrix-booking-engine), [SiteMinder](https://store.apaleo.com/apps/siteminder) and [seekda](https://store.apaleo.com/apps/seekda).
- The finder says Apaleo only when the booking page calls `api.apaleo.com` or `identity.apaleo.com`, or names `ibe-server.myibe.com/apaleo`. Otherwise it names the booking engine, and the hotel tells us it uses Apaleo.

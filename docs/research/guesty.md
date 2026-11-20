# Guesty: connecting with a pasted key

Research for CRE-25, written 2026-11-19 from Guesty's own documentation only. Every fact has its source. Guesty's docs were last updated in November 2026.

## In short

- **We can see the code a guest used.** Guesty's reservations report endpoint returns each booking's `money.coupon.code`, with the discount and the room price apart from fees.
- **We can't make or retire codes through the API.** The owner makes one coupon per creator in Guesty by hand, and turns it off by hand.
- **Keys:** the owner makes a "client ID" and "client secret" pair in Guesty and pastes both. Only Guesty Pro and Enterprise have the API; Guesty Lite doesn't.
- **Updates:** webhooks tell us about new and changed bookings, including cancellations. They're signed (Svix). They don't carry the code or the money, so we fetch the booking each time. A "changed since" search covers anything missed.
- **Booking page:** no documented place for a code in the address of Guesty's booking site. The guest types it in.
- **Testing:** no sandbox. Lite's free trial has no API. We need a real Guesty Pro account.

## 1. How the owner gets a key

The owner makes an "OAuth application" in Guesty and gets a **client ID** and a **client secret**. Both are needed; there is no single "API key".

1. Sign in to Guesty.
2. Integrations → Developer tools → OAuth applications.
3. New application, give it a name (for example "Creator Links"), Save.
4. Copy the client ID and the client secret. The secret is shown only the first time.

- Needs admin permissions and "a Guesty account with API access enabled". ([quick start](https://open-api-docs.guesty.com/docs/quick-start-guide), [Help Center: developer tools](https://help.guesty.com/hc/en-gb/articles/9370472424605-Accessing-Guesty-s-developer-tools))
- Up to 5 OAuth applications per account. More are given only if all 5 are in live use. ([developer tools](https://help.guesty.com/hc/en-gb/articles/9370472424605-Accessing-Guesty-s-developer-tools), [Help Center: Open API quick start](https://help.guesty.com/hc/en-gb/articles/38447207004701-Guesty-Open-API-Quick-start-and-troubleshooting))
- The owner can delete the application at any time, which cuts our access. ([developer tools](https://help.guesty.com/hc/en-gb/articles/9370472424605-Accessing-Guesty-s-developer-tools))
- Guesty expects owners to give such keys to outside vendors: "External apps that you may have built or are from vendors outside of the Guesty Marketplace." It warns: "Make sure you trust the vendor before granting them access." ([third-party access](https://open-api-docs.guesty.com/docs/upgrading-third-party-access-to-your-guesty-account))
- The key gives full admin access: "The Open API provides a single admin scope." There's no read-only key. ([Open API quick start](https://help.guesty.com/hc/en-gb/articles/38447207004701-Guesty-Open-API-Quick-start-and-troubleshooting))

**Plans.** The pricing table marks Open API as not included in **Lite** (1–3 listings) and included in **Pro** (4–199 listings) and **Enterprise** (200+). ([pricing](https://www.guesty.com/pricing/))

**Getting a token.** `POST https://open-api.guesty.com/oauth2/token`, form-encoded, with `grant_type=client_credentials`, `scope=open-api`, `client_id`, `client_secret`. The answer has `access_token` and `expires_in: 86400` (24 hours). Calls go to `https://open-api.guesty.com/v1` with `Authorization: Bearer <token>`. ([authentication](https://open-api-docs.guesty.com/docs/authentication))

**Limits.**

- **5 tokens per 24 hours per client ID.** "Failed tokenization attempts also consume your quota." So we keep the token and reuse it until it runs out; checking a pasted key uses one. ([authentication](https://open-api-docs.guesty.com/docs/authentication), [Open API quick start](https://help.guesty.com/hc/en-gb/articles/38447207004701-Guesty-Open-API-Quick-start-and-troubleshooting))
- Requests: 15 a second, 120 a minute, 5,000 an hour, shared by all of the account's keys. Over the limit gives HTTP 429 with `Retry-After`. ([rate limits](https://open-api-docs.guesty.com/docs/rate-limits))
- An expired token gives 401 (one place on the page says 403). ([authentication](https://open-api-docs.guesty.com/docs/authentication))

## 2. Does a booking show the code the guest used?

**Yes**, through the reservations report endpoint:

`GET /v1/reservations-reports/reservations/search?filter[confirmationCode][in]=<codes>` ([reference](https://open-api-docs.guesty.com/reference/reservationsreportsopenapicontroller_searchreservations))

Each result has `reservationId`, `confirmationCode`, `status`, `checkInDate`, `checkOutDate` (listing's local `YYYY-MM-DD`), `cancelationDate`, `guestStay.status` (`not_set`, `checked_in`, `checked_out`, `no_show`), `preCancelationMoney`, and `money` with:

- `money.coupon`: `code`, `discountValue`, `valueSaved`, `description`.
- `money.fareAccommodation`, `fareAccommodationAdjusted`, `fareAccommodationDiscount`: the room price.
- `money.fareCleaning`, `totalFees`, `subTotalPrice` ("total price before applying taxes"), `totalTaxes`, `hostPayout`, `currency`.
- `money.invoiceItems[]`: each line with `normalType`, `title`, `amount`. A coupon line has `normalType` `CO`, a promotion `PRO`, the room price `AF`, cleaning `CF`, other fees `AFE`. ([valid enumerations](https://open-api-docs.guesty.com/docs/valid-enumerations))

Amounts are numbers in the currency's units, like `600` or `43.4`, not cents. ([guest folio invoice items](https://open-api-docs.guesty.com/reference/getguestfolioinvoiceitems))

The clearest prices are in the guest folio: `GET /v1/guest-folio/overview?reservationIds=...&fields=currency,subTotalPrice,accommodationFareNet`, up to 200 bookings at a time. `accommodationFareNet` is the room price "after all discounts, promotions, markups, extra-person fees, fee deductions, adjustments", and `subTotalPrice` is "Accommodation fare plus all fees before taxes". Creator Links uses these: the room price is what the commission is on, and the fees are the extras. ([guest folio overview](https://open-api-docs.guesty.com/reference/guestfoliocontroller_getfoliooverview))

The same coupon fields appear in Guesty's reservations report: "Coupon code: The coupon's code (will appear in uppercase)". Creator Links already compares codes in uppercase. ([Help Center: reservations reports](https://help.guesty.com/hc/en-gb/articles/23404643479069-Running-reservations-reports-for-financial-data))

Other endpoints don't help:

- The newer reservations endpoints (`/v1/reservations-v3/...`) have no coupon and no money. ([search](https://open-api-docs.guesty.com/reference/reservationsopenapicontroller_searchreservations), [by IDs](https://open-api-docs.guesty.com/reference/reservationsopenapicontroller_getreservationsbyids))
- A booking's quote lists its coupons, but `GET /v1/quotes/{id}` gives an error once the quote has expired. ([get quote](https://open-api-docs.guesty.com/reference/quotesopenapicontroller_getquote))

**Room price only.** Coupons "apply only to the accommodation fare, excluding basic fees, additional fees, and taxes". That matches our rule that creators earn on the room price only. ([Help Center: managing coupons](https://help.guesty.com/hc/en-gb/articles/9358203918877-Managing-coupons))

**Where coupons work.** Only on "manual and direct integration reservations": Guesty's booking site, sites built on its Booking Engine API, and bookings staff type in. Not on Airbnb, Booking.com or Expedia. One coupon per booking. ([managing coupons](https://help.guesty.com/hc/en-gb/articles/9358203918877-Managing-coupons), [price reductions](https://help.guesty.com/hc/en-gb/articles/20545042314781-Applying-multiple-types-of-price-reductions-on-top-of-the-accommodation-fare))

## 3. Can we make and retire codes through the API?

**No.** The API has no endpoint to create, change, turn off or delete a coupon. ([API index](https://open-api-docs.guesty.com/llms.txt))

- It can only apply an existing coupon to a quote or a booking it makes itself (`couponCode`, `POST /v1/quotes/{quoteId}/coupons`). ([create quote](https://open-api-docs.guesty.com/reference/quotesopenapicontroller_create), [add coupons](https://open-api-docs.guesty.com/reference/quotesopenapicontroller_changecoupons))
- Promotions have endpoints, but only to list them and assign listings. They have no code. ([promotions](https://open-api-docs.guesty.com/reference/promotioncontroller_getlist))

So the owner makes each creator's coupon by hand, in Marketing and sales → Revenue management → Coupons → New coupon. ([managing coupons](https://help.guesty.com/hc/en-gb/articles/9358203918877-Managing-coupons))

- Name: shown to guests. Code: what the guest types. Discount: a percentage or an amount.
- For the Booking Engine API, use letters and numbers only: "coupons that contain special characters can't be redeemed". Our codes already are.
- Optional: stay dates, last booking date, a total use limit, minimum and maximum nights, and which listings. For creators: no use limit, all listings.
- Name, code and discount can't be edited later; make a new coupon instead.
- **Retire:** toggle it off ("Not active") or delete it. Bookings already made with it stay valid.

That's about a minute per creator. It's the same as "Other booking system" today, where the code is made by hand.

## 4. How Guesty tells us about bookings

**Webhooks.** Subscribe through the API only; the dashboard can't. ([developer tools](https://help.guesty.com/hc/en-gb/articles/9370472424605-Accessing-Guesty-s-developer-tools))

- `POST /v1/webhooks` with `{"url": "...", "events": ["reservation.created.v2", "reservation.updated.v2"]}`. Up to 100 per account. The URL must be HTTPS on port 443. Deleting a subscription is `DELETE /v1/webhooks/{id}`. ([create webhook](https://open-api-docs.guesty.com/reference/accountswebhookcreate), [webhooks](https://open-api-docs.guesty.com/docs/webhooks))
- The older `reservation.new` and `reservation.updated` are refused for new subscriptions and stop on 1 March 2027. ([create webhook](https://open-api-docs.guesty.com/reference/accountswebhookcreate), [migration guide](https://open-api-docs.guesty.com/docs/reservation-webhooks-migration-guide))
- **Cancellations** come as `reservation.updated.v2` with `meta.subType` `CANCELED` and `status` in `meta.changedFields`. There's no separate cancel event. ([migration guide](https://open-api-docs.guesty.com/docs/reservation-webhooks-migration-guide))
- A message looks like `{"event": "reservation.updated.v2", "data": {"accountId", "reservationId", "confirmationCode", "status", "checkInDateLocalized", "checkOutDateLocalized", "quoteId", ...}, "meta": {"eventId", "publishedAt", "subType", "changedFields"}}`. **No coupon and no money**, so we fetch the booking (section 2) on each message. Guesty recommends that: "Invoke Guesty's Open API to retrieve the complete details." ([reservation webhooks](https://open-api-docs.guesty.com/docs/webhooks-reservations), [webhooks](https://open-api-docs.guesty.com/docs/webhooks))
- `reservation.updated.v2` "Excludes guest folio and payment actions": a coupon added later by staff may not send one. The changed-since search below catches it. ([reservation webhooks](https://open-api-docs.guesty.com/docs/webhooks-reservations))

**Checking a message is really from Guesty.** Guesty sends webhooks through Svix. ([webhooks](https://open-api-docs.guesty.com/docs/webhooks), which points to [Svix: manual verification](https://docs.svix.com/receiving/verifying-payloads/how-manual))

- Each subscribed URL has its own secret: `GET /v1/webhooks-v2/secret?url=<url>`. The docs don't show the answer's field names. Recreating a subscription can change the secret.
- Headers: `svix-id`, `svix-timestamp` (seconds), `svix-signature` (space-separated `v1,<base64>`).
- Signature: HMAC-SHA256 of `<svix-id>.<svix-timestamp>.<raw body>`, keyed with the base64-decoded part of the secret after `whsec_`, base64-encoded. Compare in constant time and refuse old timestamps.

**Delivery.** Answer 2xx within 15 seconds. Failed messages are retried for about 28 hours (5 s, 5 min, 30 min, 2 h, 5 h, 10 h, 10 h). Messages can arrive up to 30 minutes late, out of order, or twice: skip a repeated `svix-id` or `meta.eventId`, and order by `meta.publishedAt`. After 5 days of failures the webhook is turned off until Guesty support turns it back on. ([webhooks](https://open-api-docs.guesty.com/docs/webhooks), [migration guide](https://open-api-docs.guesty.com/docs/reservation-webhooks-migration-guide))

**Changes since a time.** `GET /v1/reservations-v3/search?filter[lastUpdatedAt][gte]=<time>&sort=lastUpdatedAt`, 100 per page (`skip`, `limit`, `pagination.hasMore`). `lastUpdatedAt` changes on "creation, confirmation, cancellation, dates, guests, money, notes, custom fields, unit". Then fetch those bookings' coupons and money from the report endpoint by confirmation code. ([search](https://open-api-docs.guesty.com/reference/reservationsopenapicontroller_searchreservations))

**Which account.** `GET /v1/accounts/me` gives the account's `id`, `name` and `currency`. Webhook messages carry `data.accountId`. ([account](https://open-api-docs.guesty.com/reference/accountsget))

**Statuses** on a booking: `confirmed`, `reserved`, `awaiting_payment`, `inquiry`, `canceled`, `closed`, `declined`, `expired`, `alteration`, `completed`, `checked_in`, `checked_out`. A no-show shows in the report as `guestStay.status` `no_show`. ([search](https://open-api-docs.guesty.com/reference/reservationsopenapicontroller_searchreservations), [reports search](https://open-api-docs.guesty.com/reference/reservationsreportsopenapicontroller_searchreservations))

## 5. Where a code goes in the booking page address

**Not documented.** Guesty's booking site lives at `https://<name>.guestybookings.com`, with a properties page at `/en/properties`. Its search addresses take `minOccupancy` and `checkIn`, but no coupon parameter is documented. So the guest types the code at checkout. ([Help Center: Booking Engine links](https://help.guesty.com/hc/en-gb/articles/32237071010461-Promoting-your-Guesty-Booking-Engine-using-links))

Pro owners often have their own website on Guesty's Booking Engine API. If its address has a place for the code, the `{code}` slot from "Other booking system" can fill it in.

## 6. Trial, sandbox, and registering as a partner

- **No developer sandbox** is described anywhere. ([quick start](https://open-api-docs.guesty.com/docs/quick-start-guide))
- **Free trial:** "Guesty Lite starts at $9 per listing per month, with a 14-day free trial". Lite has no Open API, so it doesn't help. ([pricing](https://www.guesty.com/pricing/))
- **No registration needed** to use an owner's own key. Guesty describes owners giving keys to "vendors outside of the Guesty Marketplace". ([third-party access](https://open-api-docs.guesty.com/docs/upgrading-third-party-access-to-your-guesty-account))
- **Marketplace partners are different:** "If you are a Guesty Marketplace or Channel (OTA) Partner, please refrain from using the Open API and contact partnerships@guesty.com." Joining the Marketplace is optional and later, through "Become a Guesty Partner" (https://forms.guesty.com/become-a-partner). ([quick start](https://open-api-docs.guesty.com/docs/quick-start-guide), [Marketplace](https://www.guesty.com/marketplace/))

## What this means for the build

Guesty fits "paste a key", with these differences from a system that makes its own codes:

1. **Two fields to paste:** client ID and client secret.
2. **Codes by hand:** Creator Links shows the owner each creator's code to add in Guesty, and to turn off when retired, as it does for "Other booking system".
3. **Keep the token:** at most 5 tokens a day, so the 24-hour token is stored with the key and reused.
4. **A webhook per hotel:** on connect, Creator Links subscribes its webhook address and keeps that address's secret. Messages say which account (`data.accountId`) and which booking; Creator Links then fetches the booking with that hotel's key. This needs the hotel's key while reading a webhook.
5. **On disconnect:** delete the webhook. The owner deletes the OAuth application in Guesty.

## Not in the docs (check with a real account)

- The field name in the answer from `GET /v1/webhooks-v2/secret`.
- Whether `money.coupon` is empty or missing on a booking without a coupon.
- Whether the report endpoint updates at once after a booking, or a little later.
- Whether Guesty's booking site accepts a coupon in its address.

## What Flamur must provide to test with the real Guesty

- A Guesty **Pro** (or Enterprise) account that agrees to test: a pilot property manager's account, or one of our own. Lite won't work.
- In that account: a client ID and client secret made for Creator Links, stored with `~/toolbox/secrets/set-key`, never in chat.
- One coupon made by hand for a test creator, and its booking site or website address.
- A test booking with that code on the booking site, then cancel it.
- A public HTTPS address for Creator Links, so Guesty's webhooks can reach it.

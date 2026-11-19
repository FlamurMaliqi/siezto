# Hostaway: connecting with a pasted key

Research for CRE-26, read on 2026-11-19. Only Hostaway's own pages: the API reference (its changelog's newest entry is 2026-11-03) and Hostaway's help center. Sources are numbered at the end.

## In short

- **Yes, we can see the code a guest used.** Hostaway keeps a list that links each coupon to the booking it was used on, with the coupon's name and the room price before and after the discount [1, Coupons]. It's a separate list, not a field on the booking itself.
- **We can't make or retire codes through the API.** The API can only list coupons [1, Coupons]. The owner makes each creator's code by hand in Hostaway, and switches it off there [3].
- **Hostaway tells us about new and changed bookings** with webhooks we can set up through the API, protected by a login and password we choose [1, Webhooks; 4].
- **The owner makes the key in a minute:** Settings > Hostaway API > Create [2]. No partner sign-up is needed first.
- **There's no sandbox, test account or free trial** in Hostaway's documentation. To test with the real Hostaway, we need a real Hostaway customer to make a key for us.
- **The booking page has no place for a code in its address.** The guest types the code into the "discount code" field at checkout [6].

## 1. How the owner gets a key, and limits

The owner goes to Dashboard > Settings > Hostaway API, clicks Create, and picks a name and a "Partner" [2]. Picking a partner is required. Partners in Hostaway's Marketplace are listed by name; any other software uses the generic choice "Hostaway Public API" [2]. Hostaway then shows the **Account ID** and the **API key**, once only [2].

We turn the two into an access token with `POST https://api.hostaway.com/v1/accessTokens` (`grant_type=client_credentials`, `client_id` = Account ID, `client_secret` = API key, `scope=general`) [1, Authentication]. Then every call sends `Authorization: Bearer <token>`.

- The token lasts **24 months** [1, Authentication]. Hostaway suggests renewing it every 12 months; if the app can't, the owner has to make a new key [2]. A new token works only after 1 second [1, Authentication].
- Keep the token and reuse it. Hostaway asks apps not to make a new token per call [1, Working with authorization token]. A 403 means the token stopped working, so make a new one from the key [1, Working with authorization token].
- The docs give **no daily cap on tokens**. The limits are on calls: 200 per 10 seconds per account and 200 per 10 seconds per IP address, with a 429 answer and an `X-RateLimit-Retry-After` time when we go over [1, Rate limits].
- A token can be revoked with `DELETE /v1/accessTokens?token=...` [1, Revoke Authentication Token].
- The API needs at least one listing; without one, calls fail with 403 [2].
- **Plans:** the help center says nothing about the API depending on the plan [2]. Hostaway sells by number of listings, from 2 upwards; a host with 1 listing is put on a waitlist [8].
- **IDs as text:** from 2026-11-23, Hostaway starts sending IDs as text instead of numbers, first on payment endpoints, others later. Hostaway asks apps to accept both and keep IDs as text [9].

## 2. Does a booking show the code, and the price with extras apart?

**The code: yes, through the reservation coupons list.** `GET /v1/reservationCoupons` lists "reservation coupon" objects, which "represent the relation between Coupon and Reservation objects" [1, Coupons]. Each one has `reservationId`, `couponId`, `couponName`, `reservationBasePrice` (room price before the coupon) and `couponPrice` (room price after the coupon) [1, Reservation coupon object].

Supporting facts:

- Guests type a coupon at checkout on Hostaway's Booking Website, and staff can add one to a booking in the dashboard. Only one coupon per booking [3].
- Hostaway's own reports have a "Coupon name" and a "Coupon discount" column per booking [1, Owner Statement; 1, Finance Standard Fields].
- The Booking Website sends the coupon used on each booking to the owner's Google Analytics [5].

What the docs don't say, so a real test booking must confirm it:

- The booking itself (`GET /v1/reservations`) has **no coupon field** [1, Reservation object]. We have to read the coupons list and match it by `reservationId`.
- The coupons list shows **no filters or paging** in the docs [1, Retrieve a reservation coupons list], so we read the whole list.
- The docs don't say outright that a code typed on the Booking Website lands in this list. Everything else points that way.

**The price: yes, with extras apart.** A booking has `totalPrice`, `currency`, `cleaningFee` and `taxAmount`, and a `financeField` list where each line has a type (price, tax, fee or discount), a name such as `baseRate`, and a `total` [1, Reservation object; 1, Finance field Object]. `GET /v1/financeStandardField/reservation/{id}` gives the same split, including `baseRate` and `couponDiscount` [1, Finance Standard Fields]. Coupons apply to the base rate only [3].

For Creator Links: what the guest pays is `totalPrice`, the room price after the discount is the coupon's `couponPrice`, and everything else (cleaning, extras, taxes) counts as extras. Creators earn on the room price only, so counting taxes with the extras is on the safe side.

## 3. Can we make and retire codes through the API?

**No.** The API has `GET /v1/coupons` to list coupons, and nothing to create, change or delete one [1, Coupons]. (`POST /v1/reservationCoupons` only attaches an existing coupon to a price quote [1, Create reservation coupon object].)

The owner makes codes by hand: Dashboard > Reservations > Coupons > Add Coupon [3].

- Name: letters and digits, no spaces, unique in the account [3]; the API says uppercase letters and digits [1, Coupon object]. Creator Links' codes (A–Z and 0–9, 3 to 20 characters) fit.
- Amount: a percentage or a fixed amount off the base rate [3].
- Optional: max uses, check-in dates, validity dates and which listings [3].
- A used coupon can't be deleted or edited, only switched off [3].

From the list we can see whether a code exists and is active (`isActive`, `isExpired`) [1, Coupon object], so Creator Links can check the owner made it.

## 4. How Hostaway tells us about bookings

**Webhooks.** Hostaway's "unified webhooks" call our address when something happens [1, Unified webhooks]:

- Events: `reservation.created`, `reservation.updated`, `message.received`, and in the dashboard also `task.created` and `task.updated` [4].
- `reservation.updated` fires on changes to status, dates, listing, total price, payment status and more [4]. A cancellation is a status change.
- We can create one through the API: `POST /v1/webhooks/unifiedWebhooks` with `url`, `login`, `password` and `alertingEmailAddress`; and delete it with `DELETE /v1/webhooks/unifiedWebhooks/{id}` [1, Unified webhooks].
- One webhook covers the whole Hostaway account, all listings and channels. Each call names the listing (`listingMapId`) [4].
- Events can come late, twice or out of order [1, Webhook events; 1, Unified webhooks].
- Retries: up to 3 for network errors, 5xx or 429. Other 4xx answers are not retried. We must answer within 20 seconds. Hostaway switches off a webhook that fails for 5 days in a row [1, Unified webhooks; 4].

**How to check a webhook really comes from Hostaway:**

- The `login` and `password` we choose come back as a Basic auth header on each call [1, Unified webhook log object; 4]. Creator Links can pick a long random password per hotel.
- Calls come from three fixed IP addresses: 52.37.159.97, 52.32.104.6, 54.212.209.218 [1, Source IP addresses].
- There's no signature.

**What's in a webhook call:** the docs don't show the body. The webhook log shows each call has `accountId`, `listingMapId`, `object`, `objectId` and `event` [1, Unified webhook log object]. Hostaway itself suggests calling the API afterwards for the full details [4]. So Creator Links should treat a webhook as a nudge, then read the booking and the coupons list.

**Changes since a time:** `GET /v1/reservations` filters by `latestActivityStart` (a date), or by `dateType` = `creation` or `cancellation` with `startDate` [1, Retrieve a reservations list]. It sorts by `sortOrder=updatedOn` and pages with `afterId`, 100 per page by default [1, Retrieve a reservations list]. The `dateType` filters are on a newer query that Hostaway turns on per account; other accounts ignore them [1, Filtering by date]. The booking object doesn't list an "updated at" time. So for catching up, it's simpler to read the coupons list and then each of those bookings.

**Booking statuses:** `new`, `modified`, `cancelled`, `ownerStay`, `pending`, `awaitingPayment`, `declined`, `expired`, `inquiry` and others [1, Reservation statuses]. A Booking Website booking that isn't paid within 30 minutes becomes `expired` [7]. There's no "checked out" status.

## 5. Where a code goes in a booking page address

**Nowhere.** Hostaway's Booking Website lives at `<name>.holidayfuture.com` or the owner's own domain [6, 10]. Checkout has "an optional field for a discount code" [6]. The help center documents no address parameter that fills it in. The API gives each listing's Booking Website addresses with `GET /v1/listings?attachObjects[]=bookingEngineUrls` [1, Listing object].

So a creator's link opens the hotel's booking page, and the guest types the code at checkout.

## 6. Trial, sandbox, test account, partner sign-up

- **Sandbox or test account:** none in the API reference or the help center.
- **Free trial:** none on Hostaway's pricing page, which only asks how many listings you manage [8]; the site's "Get started" button asks for a demo [12].
- **Partner sign-up first:** not needed. Owners can make a key for any software with the generic "Hostaway Public API" choice [2]. Becoming a partner is optional, through the "Become a partner" form on the Marketplace page [11]. Partners appear in the Marketplace with a "Connect" button, and in the partner list when an owner makes a key [2, 10].

## What this means for the Hostaway connector

- The owner pastes the Account ID and the API key. Creator Links makes a token, keeps it encrypted, and makes a new one from the key when a call gets 403.
- On connect, Creator Links creates its own webhook with a random password. On disconnect, it deletes the webhook and revokes the token.
- Codes: Creator Links asks the owner to make the code in Hostaway, then checks the coupons list that it exists. Retiring is the owner switching it off.
- Bookings: on each webhook, and when catching up, Creator Links reads the coupons list, keeps bookings with its codes, and reads each of those bookings for status, dates and price.
- IDs are kept as text.

Built this way in `src/lib/booking-systems/hostaway.ts`, and tested against a pretend Hostaway (`src/dev/fake-hostaway.ts`).

### To check with a real Hostaway account

The docs leave these open, so the connector guesses them and a real test must confirm them:

1. A code typed on the Booking Website shows up in `GET /v1/reservationCoupons` with the booking's `reservationId`.
2. `couponPrice` there is the room price for the whole stay after the code.
3. The reservation coupons list takes `limit` and `offset` and answers with `count`, like Hostaway's other lists.
4. A webhook's body has the reservation in `data`, or its id in `objectId`.

## Sources

1. Hostaway Public API reference, https://api.hostaway.com/documentation. Sections: Rate limits, Webhook events, Working with authorization token, Authentication, Revoke Authentication Token, Listing object, Reservation object, Reservation statuses, Retrieve a reservations list (with Filtering by date), Finance field Object, Finance Standard Fields, Owner Statement, Coupons (Coupon object, Create reservation coupon object, Reservation coupon object, Retrieve a reservation coupons list), Webhooks (Source IP addresses, Unified webhooks), Unified webhook log object.
2. Hostaway Public API – Account & Secret Key, https://support.hostaway.com/hc/en-us/articles/360002576293-Hostaway-Public-API-Account-Secret-Key
3. Reservations: Manage Discount Coupons, https://support.hostaway.com/hc/en-us/articles/360051963433-Reservations-Manage-Discount-Coupons
4. Using Hostaway Webhooks, https://support.hostaway.com/hc/en-us/articles/360009022653-Using-Hostaway-Webhooks
5. Booking Website: Set Up Google Analytics, https://support.hostaway.com/hc/en-us/articles/4404650247835-Booking-Website-Set-Up-Google-Analytics
6. Booking Website: Search Bar and Checkout Settings, https://support.hostaway.com/hc/en-us/articles/48213177775387-Booking-Website-Search-Bar-and-Checkout-Settings ; Booking Website: Embeddable Search Bar and Calendar Widgets, https://support.hostaway.com/hc/en-us/articles/9521197987995-Booking-Website-Embeddable-Search-Bar-and-Calendar-Widgets
7. Booking Website: Common Questions, https://support.hostaway.com/hc/en-us/articles/50219711579419-Booking-Website-Common-Questions
8. Hostaway pricing, https://www.hostaway.com/pricing/
9. Hostaway Public API: IDs can be returned as text from November 23, 2026, https://support.hostaway.com/hc/en-us/articles/58226558541083-Hostaway-Public-API-IDs-can-be-returned-as-text-from-November-23-2026
10. Hostaway Marketplace: Your Gateway to Powerful Integrations, https://support.hostaway.com/hc/en-us/articles/4406922627611-Hostaway-Marketplace-Your-Gateway-to-Powerful-Integrations ; Booking Website: Overview, https://support.hostaway.com/hc/en-us/articles/4409887050011-Booking-Website-Overview
11. Hostaway Integration Marketplace, https://www.hostaway.com/marketplace/
12. Hostaway home page and demo request, https://www.hostaway.com/ and https://www.hostaway.com/get-free-demo/

# What Vayada accepts and sends

Written 2026-10-31 for step 2 of the [build plan](vayada-connection-plan.md). It's the agreement between Creator Links and Vayada, so both sides can be built at the same time. **Not approved to build:** step 2 needs Flamur's go. The parts about Vayada were checked against Vayada's main branch (commit 2c7c2ec3d), read only. Linear has the same text as a project document, and Vayada's Linear has a copy in the project for Vayada's part (see the build plan). Changes need both sides to agree, and every copy gets updated.

## In short

Vayada adds a small partner connection, with nothing about creators in it:

1. **Connect:** a hotel approves Creator Links once.
2. **Codes:** Creator Links makes and retires discount codes for that hotel.
3. **Booking updates:** Vayada tells Creator Links when a booking that used one of those codes is confirmed, changed, cancelled, a no-show or checked out. No guest names or emails.

Everything else (creators, links, commissions, payouts) stays in Creator Links. Another partner could use the same connection later.

## General rules

- Base address: `https://<vayada api>/partner/v1`. Requests and answers are JSON.
- Dates are `YYYY-MM-DD`. Times are ISO 8601 in UTC. Money is a decimal string next to its currency, like `"420.00"` and `"EUR"`, the way Vayada's promo codes already work.
- Every call sends `Authorization: Bearer <access token>`. A token works for one hotel, and only for what that hotel approved.
- Errors look like `{ "error": { "code": "conflict", "message": "…", "details": ["…"] } }`. The codes are the ones Vayada's promo code routes already use: `invalid_payload`, `unauthenticated`, `forbidden`, `not_found`, `conflict`, plus `rate_limited` (with `Retry-After`).
- Up to 60 requests a minute per hotel.
- A breaking change gets `/partner/v2`, and v1 keeps working for 6 months after that.
- Staging: a test Vayada with a test hotel and a test partner app, where each booking update can be triggered by hand.

## 1. Connect

What the hotel sees:

1. In Creator Links, the hotel clicks **Connect Vayada**.
2. Vayada's admin opens, and the hotel logs in as usual. Vayada asks: "Allow Creator Links to make discount codes and see the bookings that use them?" A login that manages several hotels picks one.
3. The hotel clicks **Allow** and is back in Creator Links. Done.

It uses the standard OAuth 2.0 authorization code flow (RFC 6749) with PKCE (RFC 7636):

- **Once:** Vayada registers Creator Links as a partner app with a client id, a client secret, its allowed return addresses, its webhook address and a webhook signing secret. There are two return addresses: `<site>/admin/connect/vayada` when the admin connects a hotel, and `<site>/hotel/connect/vayada` when the hotel connects itself on its own setup pages (CRE-9).
- **Approval:** Creator Links sends the hotel to `https://<vayada admin>/partner/oauth/authorize?response_type=code&client_id=…&redirect_uri=…&scope=promo_codes%20bookings&state=…&code_challenge=…&code_challenge_method=S256`. Only a user who runs that hotel in Vayada can approve. If the hotel has Promos switched off in the Feature Hub, the approval page offers to switch it on, because codes can't work without it.
- **Back in Creator Links:** Vayada returns to `<redirect_uri>?code=…&state=…`. Creator Links swaps the code at `POST /partner/oauth/token` (client id and secret as HTTP Basic auth, with `grant_type=authorization_code`, `code`, `redirect_uri` and `code_verifier`). The answer:

```json
{
  "access_token": "…",
  "token_type": "Bearer",
  "expires_in": 3600,
  "refresh_token": "…",
  "scope": "promo_codes bookings",
  "hotel": { "hotelId": "…", "name": "Hotel Alpina" }
}
```

- **Staying connected:** `grant_type=refresh_token` gives a new access token and a new refresh token. The old refresh token stops working.
- **The hotel's details:** `GET /partner/v1/hotel` answers with `hotelId`, `name`, `currency` (the one guests pay in), `bookingPageUrl` (like `https://alpina.booking.vayada.com`, or the hotel's own domain), `promoCodesEnabled`, and its rooms (`roomId`, `name`) for codes that apply to some rooms only.
- **Disconnecting:** the hotel clicks **Disconnect** in Vayada's settings, or Creator Links calls `POST /partner/oauth/revoke`. Vayada then stops the tokens, retires Creator Links' active codes for that hotel (decided on 2026-10-31), and sends `connection.revoked`.

Scopes: `promo_codes` lets Creator Links manage the codes it made. `bookings` lets it read the bookings that used them.

## 2. Codes

Rules:

- Creator Links sees and changes only the codes it made. The hotel sees them on its Promos page, marked "Managed by Creator Links", but can't change them there (decided on 2026-10-31).
- Codes are never deleted, only retired, so old bookings keep pointing at their code.
- A code is 3 to 20 capital letters or numbers, like `MIA10`. That's Creator Links' own rule, and it fits inside Vayada's (2 to 40 letters, numbers, `_` or `-`).
- No two active codes at a hotel can match, which is Vayada's existing rule. A clash answers `409 conflict`.
- **Use limit:** Vayada requires `maxUses` and defaults it to 1. Creator Links always sends `2147483647`, the highest Vayada allows, so a code never runs out.
- The discount is `percentage` (up to 100) or `fixed` (an amount in the hotel's currency).
- The other limits Vayada's codes already have are optional: booking dates (`validFrom`, `validUntil`), stay dates (`stayDateFrom`, `stayDateUntil`), `minBookingValue` and `applicableRoomIds`.

Calls (the same fields as Vayada's own `/hotels/:hotelId/promo-codes` routes):

- `GET /partner/v1/promo-codes` lists Creator Links' codes for the hotel, retired ones included.
- `POST /partner/v1/promo-codes` makes a code and answers `201` with it:

```json
{
  "code": "MIA10",
  "discountType": "percentage",
  "discountValue": "10",
  "maxUses": 2147483647,
  "isActive": true,
  "externalId": "<Creator Links' id for the code>"
}
```

- `PATCH /partner/v1/promo-codes/{promoCodeId}` changes the discount, the limits, or `isActive` (to pause a code). The code's text can't change: retire it and make a new one instead.
- `DELETE /partner/v1/promo-codes/{promoCodeId}` retires the code and answers `204`. Retiring twice is fine.

A code looks like this:

```json
{
  "promoCodeId": "…",
  "code": "MIA10",
  "discountType": "percentage",
  "discountValue": "10",
  "maxUses": 2147483647,
  "currentUses": 3,
  "isActive": true,
  "status": "active",
  "validFrom": null,
  "validUntil": null,
  "stayDateFrom": null,
  "stayDateUntil": null,
  "minBookingValue": null,
  "applicableRoomIds": null,
  "externalId": "…",
  "createdAt": "2026-11-02T10:00:00Z",
  "updatedAt": "2026-11-02T10:00:00Z"
}
```

## 3. Booking updates

Vayada reports a booking when it used one of Creator Links' codes, whether the code came in through a link or the guest typed it. Bookings that never got confirmed (draft, waiting for payment, declined, expired) aren't reported.

| Event | When |
| --- | --- |
| `booking.confirmed` | A booking with the code becomes confirmed. |
| `booking.changed` | The dates, rooms, amount or code of a confirmed booking change. If the code was taken off the booking, `promoCode` is `null`, and Creator Links drops the commission. |
| `booking.cancelled` | The booking is cancelled. |
| `booking.no_show` | The guest didn't come: the booking, or all of its rooms, are marked as a no-show. |
| `booking.checked_out` | The guest checked out of all rooms. |
| `connection.revoked` | The hotel disconnected Creator Links. |

Every booking event carries the booking as it is now:

```json
{
  "id": "6d1c…",
  "type": "booking.cancelled",
  "occurredAt": "2026-12-02T09:14:00Z",
  "hotelId": "…",
  "booking": {
    "bookingId": "…",
    "reference": "VAY-8F3K2",
    "version": 3,
    "status": "cancelled",
    "promoCode": "MIA10",
    "promoCodeId": "…",
    "checkIn": "2026-12-01",
    "checkOut": "2026-12-04",
    "roomCount": 1,
    "currency": "EUR",
    "totalAmount": "420.00",
    "extrasAmount": "30.00",
    "discountAmount": "46.67",
    "confirmedAt": "2026-11-05T18:22:00Z",
    "cancelledAt": "2026-12-02T09:14:00Z"
  }
}
```

- `status` is `confirmed`, `cancelled`, `no_show` or `checked_out`.
- `totalAmount` is what the guest pays for the whole booking, after the discount. `extrasAmount` is the part for extras such as breakfast, and `discountAmount` is what the code took off. The commission is a percentage of the room price only: `totalAmount` minus `extrasAmount` (decided on 2026-10-31).
- `version` goes up by one with each event Vayada sends for that booking. Creator Links ignores an event with a lower version than the one it already has.
- No guest data: no names, emails, phone numbers, addresses, notes or payment details. The reference is the only link to the guest, and only the hotel can look it up.

How the events arrive:

- Vayada sends `POST <Creator Links' webhook address>` with the event as the body.
- The `Vayada-Signature` header is `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>" with the webhook signing secret>`. Creator Links rejects a wrong signature, or one older than 5 minutes.
- Creator Links answers with a `2xx` within 10 seconds. Anything else is retried after 1 minute, 5 minutes, 30 minutes and 2 hours, then every 6 hours for 3 days. After that, Vayada marks the event as failed where its team can see it.
- An event can arrive twice. Creator Links keeps each `id` only once.
- Events can arrive out of order, which `version` handles.

Catching up, for example after downtime, and once a day anyway:

- `GET /partner/v1/bookings?updatedSince=<time>&cursor=<cursor>` answers `{ "bookings": [ … ], "nextCursor": "…" }`, with every booking with Creator Links' codes that changed since then, in the same shape as above.
- `GET /partner/v1/bookings/{bookingId}` answers with one booking.

## For Vayada's builder

Follow Vayada's AGENTS.md. Where things live today:

- **Partner apps and approvals:** `distribution.external_api_clients` exists but nothing uses it yet. It has a client id, a status, a `partner` rate tier and a credential field, so it fits the partner app. The hotel approvals and tokens need a new table: hotel, partner app, scopes, hashed tokens, approved by, revoked at.
- **Codes:** `booking.promo_definitions`. Add a `partner_client_id` column, so partner codes can be found and protected on the Promos page. Reuse the checks in `apps/api/src/routes/bookingPromoCodes.ts`, and its retire query (`status = 'retired'`, `is_active = false`). `max_uses` can't be left empty, and it defaults to 1.
- **Which bookings:** `booking.promo_applications` with `application_status = 'applied'` links a booking (`guest_booking_id`) to its code (`promo_definition_id`). Each booking has at most one. Deleting a code would clear that link, which is another reason partner codes are only retired.
- **Booking fields:** `booking.guest_bookings` has `public_reference`, `lifecycle_status`, `check_in`, `check_out`, `room_count`, `currency`, `total_amount` and `edit_revision`. Extras are in `booking.booking_addon_selections.total_amount`, and the code's discount is in `promo_applications.discount_amount`.
- **When to send:** statuses change in many places: about 15 files write `booking.booking_status_events`. Write the partner event in the same transaction as the change, as a row in `platform.outbox_events`, and let a job deliver it, like the existing outbox jobs. One shared helper, or a database trigger, makes sure no path is missed.
- **Check-out and no-shows:** the new backend doesn't set `completed`. Check-outs are in `pms.operational_booking_assignments` (`checked_out`), and the old `apps/pms-api` has its own check-out route. Until those send events, Creator Links approves 14 days after the check-out date unless the booking was cancelled or a no-show.
- **Where the work goes:** a small project in Vayada's Linear (decided on 2026-10-31). Its tasks are drafted in the build plan.

## What Creator Links adds for it

- A Vayada plug in `src/lib/booking-systems.ts`: connect, make a code, retire a code, read a booking update.
- Stored per hotel: the tokens, encrypted, and refreshed when needed. Stored per code: Vayada's `promoCodeId`. Stored per booking: Vayada's `bookingId` and the latest `version`.
- A webhook address that checks the signature, saves each event once, and updates the booking.
- A daily catch-up through `GET /partner/v1/bookings?updatedSince=…`.
- A fake Vayada that follows this document, to build and test against before Vayada's side exists.

## Open points for Flamur

1. ~~When a hotel disconnects, should its creators' codes stop working?~~ Yes, Flamur decided on 2026-10-31, so no discount is given without a commission behind it.
2. ~~Can the hotel pause or retire a Creator Links code on Vayada's Promos page?~~ No, Flamur decided on 2026-10-31: hotels change creator codes only in Creator Links, so both sides always agree.
3. ~~Which amount the commission is on?~~ Flamur decided on 2026-10-31: a percentage of the room price only, never of extras such as breakfast. How much is still open (CRE-8).
4. ~~Where Vayada's tasks for this go.~~ A small project in Vayada's Linear, Flamur decided on 2026-10-31.

# Build plan: the Vayada connection

Written 2026-10-30, rewritten the same day. Flamur gives the go step by step. **Step 1 is built** (31 October, CRE-18), and so are **Creator Links' side of step 2** (CRE-19), tested against a pretend Vayada, and **step 3**, billing by hand (CRE-20). Flamur gave the go for Vayada's side of step 2 on 2026-11-19; it went to the Vayada coordinator workspace. Step 4 isn't approved yet.

Flamur decided that Creator Links does all of the work and Vayada is just its first connection partner, like Mews and the others later. Nothing about creators goes into Vayada. The reasons are in [strategy.md](strategy.md); what Vayada's code already has is in [planning-notes-2026-10-30.md](planning-notes-2026-10-30.md), under "Finding: Vayada's code". Linear has the same plan as a project document.

## In short

A creator shares a link. It opens the hotel's booking page with the creator's discount code already filled in, so the guest types nothing. The guest books there as usual. The hotel's booking system tells Creator Links about the booking, and later whether the guest stayed. After the stay, Creator Links bills the hotel and pays the creator.

Vayada, like every booking system we connect, does only three things:

1. It lets a hotel connect Creator Links once.
2. It lets Creator Links make discount codes for that hotel.
3. It tells Creator Links about bookings that used those codes.

## The steps

1. **Creator Links basics:** hotels, creators, and a link per creator that fills in their code. This doesn't touch Vayada.
2. **The Vayada connection:** Creator Links makes the codes itself and hears about every booking by itself.
3. **After the stay:** Creator Links approves the commission, bills the hotel and pays the creator.
4. **More connections:** Mews next, then the others, each the same way.

## What Flamur needs to decide

Step 1 can be built without these. The first test with a real hotel needs them.

1. Which 1–3 Vayada hotels test it (CRE-7).
2. Which creators test it, and who finds them (CRE-8).
3. The discount: Vayada's codes give a percentage or a fixed amount off. A free extra like breakfast would need more work in Vayada. Suggestion: a percentage.
4. The commission: how much (CRE-8). It's a percentage of the room price only, never of extras (decided on 2026-10-31).
5. The name and web address for the links (CRE-6). A temporary address works for testing.
6. Where Creator Links runs, and with which accounts. Suggested on 1 November: Render in Frankfurt, about $15 a month (planning notes, step 43). Flamur said it doesn't need to be online yet.
7. ~~Where the Vayada tasks for step 2 go.~~ A small project in Vayada's Linear, decided on 2026-10-31. See "Vayada's small project" below.

## Step 1: Creator Links basics

- **Hotels:** name, booking system, booking page address, the discount and the commission.
- **Creators:** name and contact; payout details come in step 3. For the test, we add creators ourselves.
- **Codes:** one per creator and hotel, for example MIA10. A guest who types the code also counts, so creators can say it in a video.
- **Links:** one per creator and hotel, on our own address. It sends the guest straight to the hotel's booking page with the code filled in. On Vayada that is `https://<hotel's booking page>/book?promoCode=<code>`, which works today. Nothing is stored on the guest's device.
- **Bookings:** a list per code, with status and amount.

Before step 2 exists, a first test can run by hand: we make the codes on the hotel's Vayada Promos page and copy its bookings with those codes into Creator Links.

**Done when:** a creator's link opens a Vayada hotel's booking page with the code filled in and the discount in the price, and a booking with that code appears in Creator Links.

**Status, 31 October:** built and tested, and it runs on a laptop (see README.md). A replaced code keeps the creator's link working. Still to do: the test with a real Vayada hotel (CRE-7), with its code made on the hotel's Promos page.

## Step 2: the Vayada connection

The exact calls and messages are in [vayada-contract.md](vayada-contract.md). What Vayada adds, as a small partner connection with nothing about creators in it:

- **Connect:** the hotel clicks "Connect" in Creator Links and approves it once in Vayada. Creator Links then works for that hotel only.
- **Codes:** Creator Links can make, change and retire discount codes for the hotel. They show on the hotel's Promos page marked as Creator Links codes, so nobody deletes them by mistake.
- **Booking updates:** for bookings that used a Creator Links code, Vayada tells Creator Links when the booking is confirmed, changed, cancelled or a no-show, and when the guest checks out. Each update has the booking reference, code, dates, amount, currency and status. No guest name or email.

For the builder: follow Vayada's own AGENTS.md when changing its code. Codes are `booking.promo_definitions` (percentage or fixed, usage limits, dates, rooms), managed today through `apps/api/src/routes/bookingPromoCodes.ts`. The booking page already reads `promoCode` from the link, and each booking records its code in `booking.promo_applications`. Send the updates through `platform.outbox_events` and a background job, the way Vayada already sends updates out to Channex. Check-out and no-shows may still be recorded in the old PMS backend (`apps/pms-api/app/routers/admin_checkout.py`). A hotel that switched off Promos in the Feature Hub can't use codes, so connecting should check that.

**Done when:** on a test setup, a hotel connects in one click, Creator Links makes a code, a booking with that code shows up in Creator Links by itself, and its cancellation or check-out updates it.

**Status, 31 October:** Creator Links' side is built (CRE-19). Flamur's condition was that it isn't built too specific to one booking system. So the general part works the same for any booking system: connecting, sending codes, taking in booking updates and catching up on lost ones. Everything about Vayada is in one file. Until Vayada's side exists, it's tested against a pretend Vayada that follows the contract (`npm run fake-vayada`), and the "Done when" above works there on a production build. Vayada's side waits for Flamur's go.

Building it turned up small gaps in the contract. Creator Links assumes these until both sides agree:

- The token and revoke calls are on Vayada's API address, not the admin's.
- The token call takes form fields and answers errors the OAuth way, like `{ "error": "invalid_grant" }`.
- `POST /partner/v1/promo-codes` takes the fields shown and answers with the whole code, `promoCodeId` included.
- `GET /partner/v1/promo-codes` answers `{ "promoCodes": [ … ] }`.

### Vayada's small project

Flamur decided on 2026-10-31 that Vayada's part goes into a small project in Vayada's Linear. It was created the same day, from a Vayada workspace: [Creator Links partner connection](https://linear.app/vayadacom/project/creator-links-partner-connection-db4407a5d1f8) (P-VAY-32). Everything is in Backlog and assigned to Flamur. Its copy of the contract is the project document [Contract: what Vayada accepts and sends](https://linear.app/vayadacom/document/contract-what-vayada-accepts-and-sends-c2e52221c382). Changes need both sides to agree, and every copy gets updated.

**Project: Creator Links partner connection.** A small partner connection, so Creator Links can make codes for a hotel and hear about the bookings that used them. Nothing about creators goes into Vayada. The spec is [vayada-contract.md](vayada-contract.md). It waits for Flamur's go for step 2.

1. **Partner apps and hotel approval (VAY-2436):** register Creator Links as a partner app, add the approval page in Vayada's admin, the token, refresh and revoke calls, and `GET /partner/v1/hotel`. Done when a test hotel connects in one click, and disconnecting stops its tokens.
2. **Partner codes (VAY-2437):** add `partner_client_id` to `booking.promo_definitions`, and `/partner/v1/promo-codes` (list, create, change, retire) using the existing checks. The Promos page shows these codes as "Managed by Creator Links" and doesn't let the hotel change them. Disconnecting retires them. Done when Creator Links makes a code and a guest can use it on the booking page.
3. **Booking updates (VAY-2438):** an outbox event for each change to a booking with a partner code (confirmed, changed, cancelled, no-show), delivered signed and retried. It also sends `connection.revoked`, because it builds the delivery that needs. Done when a test booking with a partner code reaches a test webhook, and so does its cancellation.
4. **Check-out updates (VAY-2439):** `booking.checked_out` from the PMS (`pms.operational_booking_assignments`, and the old `apps/pms-api` check-out route). Done when checking out a test guest sends the event. The old `apps/pms-api` deploy has been switched off since 2026-08-30, so a change to its check-out route needs Flamur's decision before it goes live.
5. **Catching up (VAY-2440):** `GET /partner/v1/bookings?updatedSince=…` and `GET /partner/v1/bookings/{bookingId}`. Done when they return the same bookings the events described.
6. **Staging setup (VAY-2441):** a test hotel, a test partner app pointing at Creator Links' staging, and a way to trigger each event by hand.

In Linear, each task is blocked by the one it builds on: 2 by 1, 3 by 2, and 4 and 5 by 3. Task 6 can start any time.

## Step 3: after the stay

Creator Links (CRE-12, CRE-13):

- The commission is approved 14 days after check-out, unless the booking was cancelled or a no-show. If the desk never checks the guest out, it counts from the check-out date.
- Each month: one invoice per hotel for approved commissions, and one payout per creator.
- For the first test, invoices and payouts can be done by hand. Automatic payouts come later (Stripe Connect and the others in CRE-13).
- Creators see their bookings and earnings. Hotels see their creators, their bookings and what they owe.

**Done when:** a test month gives the hotel a correct invoice and the creator a correct payout.

**Status, 1 November:** built (CRE-20). A booking's commission is approved 14 days after its check-out date, unless it was cancelled, a no-show, or its code was taken off. Once a month is over, the admin's Billing page bills it: one invoice per hotel and one payout per creator (one per currency, if there are several), for every commission approved by the month's end and not billed before. Each commission is fixed when it's billed, so later changes to the booking or the rates don't change a sent invoice. Each invoice and payout is a page to print or send, the creator's payout details are kept encrypted, and each one is marked paid by hand.

- The hotel pays its commission on the room price only. How much of it the creator gets is a setting per hotel, the creator's share, because the split is still Flamur's call (CRE-8). Hotels made before this give the creator the whole commission until someone sets it.
- Not yet a legal invoice: Creator Links' company details, VAT and payment terms are missing, so for the first test, copy the numbers into a real invoice.
- A booking cancelled after its commission was billed needs a correction by hand; there are no credit notes yet.
- Still to come: automatic payouts (Stripe Connect and the others in CRE-13), tax forms, and pages where creators and hotels see their own numbers.

## Step 4: more connections

Mews comes next: its marketplace app lets us make codes after the hotel connects, and reports bookings and stays. Then the others in [strategy.md](strategy.md). Each connection does the same jobs: make codes, report bookings. Where a system can't, the fallbacks in strategy.md apply, such as copied booking emails.

## Later: a cookie on Vayada, as an extra

Flamur added this on 2026-10-31 as an extra for later. The code stays the main way, because it works without a cookie and on every booking system.

- **What it adds:** a guest clicks a creator's link, agrees to cookies, leaves, and books days later without the code. The booking still counts for that creator.
- **How:** the creator's link also passes the link's name to Vayada's booking page, next to the code. Only after the guest agrees to cookies in Vayada's privacy choice (VAY-2223) does the booking page keep it in its own cookie. When the guest books, Vayada stores it on the booking, and the booking update carries it next to the code.
- **Rules:** if a booking has both a code and a cookie, the code wins, because the guest chose it. The cookie lasts a set number of days (Expedia uses 7), and the last click counts. It only works on the same phone or computer.
- **Only on Vayada:** browsers often block cookies from our own site on other pages, and Mews and Cloudbeds can't keep one for us.
- **Before building it:** the lawyer check (CRE-17), and the cookie goes into each hotel's privacy notice.

## Before the first real payout

- The code in the link says which creator sent the guest, like the per-creator codes the design already allows for Mews. The EU's data protection board counts tracking links too (EDPB Guidelines 2/2023). Our reading is that the code is needed to give the guest the discount they came for, and nothing is stored on their device. A lawyer checks this (CRE-17).
- Each hotel signs a contract with us. Vayada sends no guest names or emails, so it covers much less guest data.
- A creator's code can leak to coupon sites. Creator Links sees the bookings per code and can retire a code and make a new one.
- Creators label their links as paid (CRE-13).

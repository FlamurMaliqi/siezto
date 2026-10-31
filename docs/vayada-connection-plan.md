# Build plan: the Vayada connection

Written 2026-10-30, rewritten the same day. Flamur gives the go step by step. **Step 1 is built** (31 October, CRE-18); the other steps aren't approved yet.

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
4. The commission: how much, and on which amount: the room price only, or with extras and taxes (CRE-8).
5. The name and web address for the links (CRE-6). A temporary address works for testing.
6. Where Creator Links runs, and with which accounts.
7. Where the Vayada tasks for step 2 go: Vayada's Linear, because they change Vayada's code, or this workspace.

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

What Vayada adds, as a small partner connection with nothing about creators in it:

- **Connect:** the hotel clicks "Connect" in Creator Links and approves it once in Vayada. Creator Links then works for that hotel only.
- **Codes:** Creator Links can make, change and retire discount codes for the hotel. They show on the hotel's Promos page marked as Creator Links codes, so nobody deletes them by mistake.
- **Booking updates:** for bookings that used a Creator Links code, Vayada tells Creator Links when the booking is confirmed, changed, cancelled or a no-show, and when the guest checks out. Each update has the booking reference, code, dates, amount, currency and status. No guest name or email.

For the builder: follow Vayada's own AGENTS.md when changing its code. Codes are `booking.promo_definitions` (percentage or fixed, usage limits, dates, rooms), managed today through `apps/api/src/routes/bookingPromoCodes.ts`. The booking page already reads `promoCode` from the link, and each booking records its code in `booking.promo_applications`. Send the updates through `platform.outbox_events` and a background job, the way Vayada already sends updates out to Channex. Check-out and no-shows may still be recorded in the old PMS backend (`apps/pms-api/app/routers/admin_checkout.py`). A hotel that switched off Promos in the Feature Hub can't use codes, so connecting should check that.

**Done when:** on a test setup, a hotel connects in one click, Creator Links makes a code, a booking with that code shows up in Creator Links by itself, and its cancellation or check-out updates it.

## Step 3: after the stay

Creator Links (CRE-12, CRE-13):

- The commission is approved 14 days after check-out, unless the booking was cancelled or a no-show. If the desk never checks the guest out, it counts from the check-out date.
- Each month: one invoice per hotel for approved commissions, and one payout per creator.
- For the first test, invoices and payouts can be done by hand. Automatic payouts come later (Stripe Connect and the others in CRE-13).
- Creators see their bookings and earnings. Hotels see their creators, their bookings and what they owe.

**Done when:** a test month gives the hotel a correct invoice and the creator a correct payout.

## Step 4: more connections

Mews comes next: its marketplace app lets us make codes after the hotel connects, and reports bookings and stays. Then the others in [strategy.md](strategy.md). Each connection does the same jobs: make codes, report bookings. Where a system can't, the fallbacks in strategy.md apply, such as copied booking emails or the guest forwarding their confirmation.

## Before the first real payout

- The code in the link says which creator sent the guest, like the per-creator codes the design already allows for Mews. The EU's data protection board counts tracking links too (EDPB Guidelines 2/2023). Our reading is that the code is needed to give the guest the discount they came for, and nothing is stored on their device. A lawyer checks this (CRE-17).
- Each hotel signs a contract with us. Vayada sends no guest names or emails, so it covers much less guest data.
- A creator's code can leak to coupon sites. Creator Links sees the bookings per code and can retire a code and make a new one.
- Creators label their links as paid (CRE-13).

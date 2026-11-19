# Planning notes, 29–30 October 2026

Planning chat between Flamur and Claude, after the research chat. Nothing was built, and no tickets changed. Flamur's new direction was added to [strategy.md](strategy.md), AGENTS.md and the Linear project overview, all marked as not final. The same notes are in Linear: project "First hotels", document "Planning notes, 29–30 October 2026" (https://linear.app/creator-links/document/planning-notes-29-30-october-2026-89767914a944). Read this before continuing.

## Where we stopped

**Update, 19 November:** Flamur decided on small wins first: the ways that need nobody's approval (copied booking emails, pasted keys). The outreach page became "Selling by booking system", for the GTM cofounder's hotel outreach (steps 49 and 50).

**Update, 15 November:** Flamur came back after two weeks and asked for the status and the current flow. Flamur wants to add hotels that don't use Vayada in the first test too, so the admin now has an "Other booking system" choice, with codes and bookings by hand (step 46).

**Update, 1 November:** Flamur said yes to step 3. It's built and tested (CRE-20, step 39): commissions are approved 14 days after check-out, and each month gives one invoice per hotel and one payout per creator, paid by hand. It's committed and on GitHub, in the private repo [FlamurMaliqi/creator-links](https://github.com/FlamurMaliqi/creator-links) (step 41). Still Flamur's call: the split between creator and Creator Links (CRE-8), Vayada's side of step 2, and step 4. Putting it online can wait too, Flamur said (step 44).

**Update, evening of 31 October:** Flamur said yes to building Creator Links' side of the Vayada connection, on one condition: not too specific to one booking system. It's built and tested against a pretend Vayada (CRE-19, step 36), and committed but not pushed, because the repo has no remote yet. Vayada's side waits for Flamur's go.

**Update, end of 31 October:** Flamur said yes to writing down exactly what Vayada needs to accept and send. It's [vayada-contract.md](vayada-contract.md), also a Linear document. Flamur answered its four open points the same day (steps 28 to 33), and added a cookie on Vayada as a later extra. Vayada's part became a small project in Vayada's Linear, created the same day (step 34). Step 2 isn't approved yet.

**Update, later on 31 October:** Flamur parked Cloudbeds and said yes to building Creator Links itself. Claude built step 1 of the build plan (CRE-18), tested it and committed it; README.md says how to run it. Next: the test with a real Vayada hotel (CRE-7).

**Update, 31 October:** Flamur asked how Creator Links would be built technically. Claude explained it (see "Technical approach Claude proposed"), then explained it more simply. After that, Claude covered how the link works, what Creator Links does versus each connected booking system, and how Mews and Cloudbeds would make codes. Flamur found the Cloudbeds options a hassle and parked Cloudbeds (see "Parked: Cloudbeds codes"). Still open: whether to start building Creator Links itself. Nothing was built.

**Update, later on 30 October:** Flamur decided Creator Links is a standalone tool, and Vayada connects to it directly. Flamur isn't sure yet how that connection should work. Claude recommended treating Vayada like any other booking system (see strategy.md) and asked to read Vayada's booking page code to check it fits. Flamur replied that since we own Vayada, it can be far more seamless and native than codes. Claude proposed a version with no code and no email step (see strategy.md) and asked again to read Vayada's booking page code. Flamur said yes; the findings are below ("Finding: Vayada's code"). Flamur said yes to a step-by-step build plan, which is now [vayada-connection-plan.md](vayada-connection-plan.md). Claude asked whether to start building step 1. Flamur then said Creator Links should do all of this, and Vayada is just its first connection partner. Claude rewrote the plan that way (Creator Links makes the codes, Vayada reports the bookings) and asked whether to start building Creator Links itself. Waiting for Flamur's answer.

Before that, the open question to Flamur was: **should we start with the hotels that already use Vayada's booking page?** Flamur confirmed that hotels use Vayada's booking page today, then paused the planning before answering.

## What Flamur said (direction, not final)

1. **Don't aim for 100% of hotels at first.** Start with the easiest way to hear about bookings and grow from there. Flamur suggested the one-click app connection.
2. **"It doesn't make sense to keep [Creator Links and Vayada] separate right now."** This reverses the rule set on 2026-10-29 ("no Vayada code, data or accounts"). What "not separate" covers is still open: using Vayada's code, running this as a Vayada feature, or moving the Linear work and repo. Until Flamur defines it, AGENTS.md says to ask before using Vayada code, data or accounts.
3. Flamur asked whether we could offer **both** ways: booking on the hotel's own website, and our own booking page as an extra channel (like ddriftt). Claude's advice was to keep our own booking page for later. Flamur didn't answer.
4. **The Vayada marketplace is completely removed.** So Vayada has no creators today.
5. **Some hotels use Vayada's booking page today.**

## Recommendations Claude gave (none approved)

**If the app comes first, start with Mews only:**

- The hotel clicks once. Bookings and cancellations then reach us by themselves.
- We can create a code per creator, so the guest skips the email step.
- Mews needs 1 real pilot hotel for 2 weeks. Cloudbeds needs 5.
- We can build on Mews' free demo system while waiting for approval (weeks).
- Needed from Flamur: one hotel on Mews willing to test it for 2 weeks. This is Mews' rule before it lists an app, and Mews doesn't supply the hotel.
- Catch: before approval, a Mews hotel can only use the guest-forward way. Mews can't send booking emails to outside addresses.

**Also build the booking-email copy**, because it needs nobody's approval (SiteMinder, Little Hotelier, Guestline and others, but not Mews). Flamur didn't answer.

**Latest recommendation: start with hotels on Vayada's booking page.**

1. The guest books on the hotel's own booking page, which Vayada already runs, so the main rule still holds.
2. We see every booking and cancellation ourselves, without anyone's approval.
3. Those hotels can be the first test hotels, so we don't need to find a Mews hotel yet.
4. Mews and the other ways come later, for hotels that don't use Vayada.

## Finding: app store scan (2026-10-30)

We checked every app: **1,009 in the Mews Marketplace and 502 in the Cloudbeds Marketplace.** None of them pays creators for bookings made on the hotel's own website. Full list (name, store, category, description, link): [research/mews-cloudbeds-app-store-scan-2026-10-30.csv](research/mews-cloudbeds-app-store-scan-2026-10-30.csv)

Closest matches:

- **ddriftt (Mews)**, the closest rival. Creators ("curators") share hotel links. The guest books on the creator's page, and the booking is created in Mews automatically. So it's the extra-sales-channel model we rejected. A 15% commission was reported but not confirmed. https://www.mews.com/en/products/marketplace/ddriftt
- **JENIE (Cloudbeds):** past guests earn commission when friends book; it seems to use its own booking site (unconfirmed). https://www.cloudbeds.com/integrations/jenie/
- **Evolusen (Cloudbeds):** matches hotels with creators and tracks reach. No booking tracking or commission.
- **Flip.to (Cloudbeds), Hotelinking, Glu, The Guestbook (Mews):** reward guests for sending friends. No creator commission.
- Ruled out: Triptease, Bookboost, Revinate, Cendyn, Sojern, Levels Revenue, and the loyalty apps (Direct+, Stash, Journey, Laasie, Loyco, StayRewards, AKIN).
- Hoteliate, Wink and Clock PMS+ are in neither store. Cloudbeds' "Influencers & Social Media Marketing" category has 45 entries, almost all agencies.
- Mews' and Cloudbeds' own programs: Cloudbeds charges commission on direct bookings its own ads bring in. Both run referral programs that pay for bringing new hotels, not guests.

Bottom line: the spot we want is still free in both stores. ddriftt shows that Mews accepts apps like ours, and it's a rival to watch.

## Finding: what Vayada has (read-only look at local Vayada notes, 2026-10-30)

- Vayada has its own booking page, its own hotel system (PMS) and a finance part that can pay money out.
- Vayada had an affiliate (creator commission) feature. Its old version was retired in September 2026 (VAY-1499, VAY-1500). The booking page still records referral clicks, using cookies. Our design avoids cookies. *(Wrong: the code shows the booking page sets no cookies before the guest's privacy choice. See "Finding: Vayada's code" below.)*
- A September 2026 working design (VAY-1056, "Shared affiliate interface and Marketplace journey") described the same idea as Creator Links: creators should earn even at hotels that don't use Vayada's PMS or booking page. It treated the Marketplace as the creators' home, and the Marketplace has since been removed.

## Finding: Vayada's code (read only, 30 October)

Flamur allowed a read-only look at Vayada's booking page code. Nothing in Vayada was changed. The app code is in `~/git/vayada-marketplace/vayada`; that checkout sits on an old branch in the middle of a merge, so read `origin/main` instead (this look used commit 8e3797d3e, exported with `git archive` to a scratch folder).

Already there:

- **Links fill in the booking.** The booking page (`apps/booking-web`, one subdomain per hotel such as `<slug>.booking.vayada.com`, or the hotel's own domain) reads `checkIn`, `checkOut`, `adults`, `children` and `promoCode` from the link and keeps them through the booking flow.
- **No cookies.** The booking page sets no cookies before the guest's privacy choice (VAY-2223). Its analytics events need consent and send no cookies (VAY-2197).
- **Bookings keep their code and status.** `booking.guest_bookings` has a status (confirmed, canceled, no_show, completed and others), with a log of every change in `booking.booking_status_events`. `booking.promo_applications` records the promo code a booking used. Bookings also carry a channel and a direct source (`booking_engine`, `social_media` and others), but no creator.
- **Stays.** The PMS marks each booked room as checked in, in house or checked out (`pms.operational_booking_assignments`) and records no-shows. Nothing in the new backend seems to set a booking to `completed`, so check-out is the proof of stay.
- **Switches.** Hotels turn modules on and off in the Feature Hub (`packages/feature-hub`): Add-ons, Financials, Inbox, Promos, Reviews. A "Creators" module would fit there.
- **Sending events out.** `platform.outbox_events` and background jobs deliver events reliably. Nothing sends booking events to an outside system yet.
- **Unused deep links.** `distribution.booking_deep_link_contexts` has a `referral_code` column and a token link that keeps dates and codes on the server, but no code uses it.

Missing, for the Vayada side (written for the native design, which was then replaced: Creator Links does all of the work and Vayada is a connection partner; see the build plan):

1. The creator on the booking, carried from the link the way `promoCode` is.
2. The creator's perk on the page and in the price. Promo codes only give a percentage or fixed discount; a free extra like breakfast would be a free add-on.
3. Booking updates to Creator Links: new, changed, cancelled, no-show, checked out.
4. A "Creators" switch in the Feature Hub that connects the hotel to Creator Links.

Warnings:

- Vayada built a full creator program inside Vayada before: about 60 database changes for click capture, earnings and payouts. Its click capture never went live, and all of it was removed in VAY-2272 (migrations 0496–0504). Keep Vayada's part to the four pieces above; creators, commissions and payouts live in Creator Links.
- Vayada's pricing is being rebuilt. Old price code answers "Pricing is unavailable while the TypeScript pricing system is rebuilt"; the new pricing already handles promo codes and last-minute discounts. The perk has to be built on the new pricing.

## Technical approach Claude proposed (31 October, not approved)

- **Parts:** one web app in TypeScript and Next.js, with screens for creators, hotels and us. One Postgres database for hotels, creators, codes, bookings, commissions and payouts. A daily job approves commissions 14 days after check-out and catches up on missed booking updates. A monthly job makes invoices and payouts. Login is through WorkOS. Payouts are done by hand at first, then Stripe. Hosting is Flamur's call (decision 6 in the build plan); for the test, Claude suggested Vercel with a Postgres database in the EU.
- **The link:** a short address on our site (`<our site>/mia`) looks up the creator's code and sends the guest on to the hotel's booking page with the code added. On Vayada that is `<hotel>.booking.vayada.com/book?promoCode=MIA10`. No cookie is set, and only the click count is stored.
- **Booking updates:** they arrive as signed messages. Each is saved once, even if it's sent twice, and matched to a creator by its code. A guest who types the code in by hand counts too.
- **One plug per booking system** (an adapter), with four actions: connect, make a code, retire a code, read a booking update. A manual plug allows tests by hand. Vayada is the first real plug, and Mews comes next.
- **What Vayada adds:** a Connect button (OAuth), making and retiring codes on top of its existing promo codes, and booking messages sent through its existing outbox. It also adds a list of recent changes, for catching up on lost messages.
- **Order:** write down what Vayada accepts and sends. Then build Creator Links against a fake Vayada on the laptop, so no accounts are needed. Then build Vayada's side and test with one real hotel.

## Finding: codes in Mews and Cloudbeds (31 October)

- **Mews** calls codes "voucher codes". A voucher unlocks rates (`AssignedRateIds`) and has no discount of its own, so the discount sits in a creator rate the hotel sets up once. After the hotel adds our app, Creator Links can add a voucher and a code for each creator by itself (`vouchers/add`, `voucherCodes/add`, `voucherCodes/delete`). One voucher can have many codes. Sources: [vouchers](https://docs.mews.com/connector-api/operations/vouchers), [voucher codes](https://docs.mews.com/connector-api/operations/vouchercodes).
- **Cloudbeds** ties each promo code to a rate plan. One code can be on several rate plans, and rate plans with a code aren't sent to OTAs. The newer API (v2) can create a rate plan with a `promoCode`, priced as a percentage or a fixed amount off another rate plan (`derivedRatePlanId`, `derivedType`, `derivedValue`). Each call needs a `roomTypeId`, so a rate per creator could mean one rate per creator per room type: 5 room types and 20 creators would make 100 rates. The `write:rate` permission it needs isn't in the listed permissions, so confirm with Cloudbeds. This corrects the 29 October research, which said Cloudbeds codes can only be made by hand. Source: [create a rate plan](https://developers.cloudbeds.com/reference/rateplancontrollercreate).
- **Cloudbeds link options:** the booking page reads `promo`, `checkin`, `checkout`, `adults`, `kids`, `rate_plan`, `room_type`, `allotment_block_code` and `utm_source` from the link when it loads. The booking data (`getReservation`) has `source`, `origin` (its values aren't documented), `allotmentBlockCode` and custom fields, but no UTM or promo code field. Nobody has confirmed whether `utm_source` ends up on the booking. Sources: [link options](https://myfrontdesk.cloudbeds.com/hc/en-us/articles/32048321731739-Cloudbeds-Booking-Engine-Immersive-Experience-2-0-Everything-you-need-to-know), [getReservation](https://developers.cloudbeds.com/reference/get_getreservation-2).

## Parked: Cloudbeds codes (31 October)

Flamur thought it was too much hassle for the hotel to make a code by hand, and parked Cloudbeds. The last idea, still unchecked: after the hotel clicks Connect, Creator Links makes one creator rate with one code through the v2 API. Each creator's link then adds a tag (`utm_source=<creator>`) that tells us who sent the guest. Before choosing it, check three things:

1. Cloudbeds lets our app create rates.
2. Cloudbeds saves the tag on the booking.
3. A lawyer is fine with the tag, which unlike a code is only there for tracking (CRE-17).

A guest who types the code in by hand couldn't be matched to a creator. The other options are a rate per creator (many rates) or the email step.

## Explanations that worked for Flamur

Flamur understood the design best as one concrete example (hotel code BREAKFAST, creator Mia, guest sara@mail.com). Key points Flamur asked about:

- **The code alone isn't enough.** It only unlocks the creator price or perk. The booking stays inside the hotel's system, which we can't see, and every creator shares the same code. The guest's email tells us which creator sent them, and one of the four ways tells us the booking happened.
- **Why four ways:** each booking system allows different ones: an app, a copy of the booking email, a Google tag, or the guest forwarding their confirmation. Each hotel uses only one, picked from its booking system during setup.
- **Guest forward in detail:** the guest forwards the confirmation to get the perk, AI reads it, and we send a voucher with a QR code. Staff scan it at check-in, which proves the stay. The downside is that some guests won't forward it.

## Open questions for next time

1. Start with hotels on Vayada's booking page? (Pending. Flamur wants a direct Vayada connection; see the update above.)
2. ~~What exactly does "not separate from Vayada" mean?~~ Answered later on 30 October: a standalone tool that Vayada connects to directly. The rule in AGENTS.md, docs/strategy.md and the project overview now says so, and the work stays in this Linear workspace.
3. Where do the creators come from now that the Vayada marketplace is gone? (CRE-8)
4. When Mews comes: which Mews hotel can be the 2-week pilot? (CRE-7, CRE-14)
5. Our own booking page as an extra channel: later, or never?
6. Should we build the booking-email copy alongside?
7. ~~Start building Creator Links itself?~~ Yes, on 31 October. Step 1 is built (CRE-18).
8. Cloudbeds codes: parked on 31 October. See "Parked: Cloudbeds codes".

## The conversation, step by step

1. Claude summed up where things stand and suggested starting with the first region and pilot hotels (CRE-7). Flamur asked for it simpler, then for a detailed walkthrough of the technical solution.
2. Claude walked through the design in five parts: hotel setup, the guest books, which creator sent the guest, how we hear about the booking, and what happens after the stay. Flamur asked for it simpler, and got it in four steps: the creator shares a link; the guest gets a code and books on the hotel's website; the hotel's system tells us, and the guest's email shows the creator; after the stay, the hotel pays us and we pay the creator.
3. Flamur checked that there are different ways to hear about bookings, then asked why there are four and what each one is. Claude explained the app, the booking-email copy, the Google tag and the guest forward, each with its downside.
4. Flamur asked for more detail on the guest forward. Claude explained the steps before the stay (forward, AI reads it, voucher with a QR code) and at the hotel (staff scan the QR code at check-in).
5. Flamur asked whether the code alone is enough. It isn't, and Claude explained why with the BREAKFAST, Mia and sara@mail.com example.
6. Flamur suggested building for the easiest case first, not 100% of hotels, for example the app. Claude pointed out that apps need approval and recommended Mews only. Flamur asked why we need a Mews pilot hotel: it's Mews' rule before it lists an app.
7. Flamur asked what we can offer besides the app. Claude listed the email copy, the Google tag, the guest forward and pasting a key (holiday rentals), and suggested also building the email copy. Flamur didn't answer that.
8. Flamur asked whether Mews or Cloudbeds already offer this. A quick search found nothing, and Flamur asked for a full check. The scan of all 1,511 apps found nothing exact; ddriftt is the closest.
9. Flamur asked how ddriftt differs from ours, and Claude compared them side by side. Flamur: "we can do both right?" Claude said yes in theory, but it means building a full booking page, taking payments, competing with ddriftt head-on and reversing a decision, so it advised keeping it for later.
10. Flamur asked whether Vayada's booking page could be used. Claude reminded Flamur of the rule to keep this separate from Vayada. Flamur said it doesn't make sense to keep them separate right now. Claude looked at local Vayada notes and wrongly said Vayada has creators. Flamur corrected this: the marketplace is completely removed.
11. Flamur confirmed that hotels use Vayada's booking page today. Claude recommended starting with those hotels. That question is still open.
12. Flamur asked to save all the context in Linear, then to save everything.
13. In a new session, Claude asked again whether to start with hotels on Vayada's booking page. Flamur: make Creator Links a standalone tool, with a direct integration between Creator Links and Vayada; not sure yet about the best way to integrate.
14. Claude suggested treating Vayada like any other system, with a code per creator. Flamur: since we own Vayada, it can be far more seamless and native. Claude suggested the version without a code or an email step.
15. Flamur allowed a read-only look at Vayada's code. Findings in "Finding: Vayada's code".
16. Flamur asked for the findings simpler: Vayada already does most of the work, and three things need adding (the perk on the page, the creator on the booking, updates to Creator Links). Flamur said yes to writing down the build steps.
17. Claude wrote the build plan, [vayada-connection-plan.md](vayada-connection-plan.md), also a Linear document, and asked whether to start building step 1.
18. Flamur asked for the plan simpler, then asked whether recording the creator and giving the discount shouldn't be in Creator Links itself. Claude suggested a code per creator, made by Creator Links and filled in by the link, with Vayada only reporting bookings.
19. Flamur: Creator Links should do all of this; Vayada is just the first connection partner. Claude rewrote the plan that way and asked whether to start building Creator Links itself.
20. On 31 October, Flamur asked for the technical side of building Creator Links. Claude walked through it (see "Technical approach Claude proposed"). Flamur asked for it simpler and got four steps: the guest clicks the link and books with the discount filled in, Vayada tells us, the money is approved 14 days after the stay, and each month we bill the hotel and pay the creator.
21. Flamur asked how the link works. A short address on our site sends the guest to the hotel's booking page with the creator's code added, and Vayada's page takes off the discount. That already works today, as long as the code exists in Vayada.
22. Flamur asked what Creator Links does and what each connected system does, going forward without Vayada. Creator Links handles creators, links and codes, matching bookings, approval, billing and payouts. Each system only connects once, makes the code and reports bookings. We can build Vayada's part ourselves. For other systems, we use what they already offer, with fallbacks.
23. Flamur asked how Mews and Cloudbeds would make codes. The findings are in "Finding: codes in Mews and Cloudbeds".
24. Flamur asked for another way for Cloudbeds. Claude found the link tag (`utm_source`), but the hotel would still make one code by hand. Flamur said that's a hassle too. Claude suggested that Creator Links make that code itself through the v2 API.
25. Flamur parked Cloudbeds for now.
26. Flamur said yes to going back to building Creator Links itself. Claude created CRE-18 and built step 1: hotels, creators, a code and link for each creator, bookings entered by hand, and the link that fills in the code on the hotel's booking page. A replaced code keeps the link working. The admin needs a password everywhere except on the laptop. The type check, 23 tests, the production build and 18 end-to-end checks passed.
27. Flamur said yes to saving the work in git (two commits, not pushed: the repo has no remote yet), then yes to writing down what Vayada accepts and sends. Claude checked Vayada's code again (read only, commit 2c7c2ec3d) and wrote [vayada-contract.md](vayada-contract.md). One surprise: Vayada's codes default to a single use, so Creator Links must always set the highest use limit.
28. Open point 1 in the contract: Flamur decided that when a hotel disconnects, its creators' codes stop working.
29. Open point 2: hotels change creator codes only in Creator Links, never on Vayada's Promos page.
30. Open point 3: Flamur decided that creators earn a percentage of the room price only, not of extras ("not upselling stuff"). Added to strategy.md, the project overview and CRE-8. The booking form in step 1 still asks for the amount paid; it should ask for the room price once commissions are worked out (step 3).
31. Flamur asked whether Creator Links could work like a classic affiliate link: save the click, then check whether the booking happened. Claude explained that this needs a cookie to connect the click and the booking, and in Europe that needs the guest's OK. The code already does the job without one. Flamur: "the cookie way is cooler". Claude explained the two catches (many guests say no to cookies, and only the hotel's own booking page can keep the cookie, so it works on Vayada but not on Mews or Cloudbeds). Claude suggested both: the code always, plus a cookie on Vayada for guests who agree.
32. Flamur said yes to adding the cookie as an extra for later. It's in the build plan, strategy.md, the project overview and CRE-17. The question about where Vayada's tasks go (decision 7) is still open.
33. Decision 7: Vayada's part goes into a small project in Vayada's Linear ("yes as a small project"). Claude drafted its six tasks in the build plan and noted the exception in AGENTS.md. This project's sessions can't reach Vayada's Linear, so the project isn't created yet.
34. Flamur said yes to creating it. This session only sees Creator Links' Linear, so Claude started a helper in a Vayada workspace. It created [Creator Links partner connection](https://linear.app/vayadacom/project/creator-links-partner-connection-db4407a5d1f8) (P-VAY-32) with the contract as a project document and the six tasks VAY-2436 to VAY-2441, all in Backlog and assigned to Flamur. The helper found that the old `apps/pms-api` deploy has been switched off since 2026-08-30, so a check-out change there needs Flamur's decision before it goes live (noted on VAY-2439).
35. Flamur said yes to saving the notes in git (one commit, not pushed). Claude asked whether to start building Creator Links' side of the Vayada connection, tested against a pretend Vayada.
36. Flamur: "yeah but just make sure that you are not building to specific to mews right now". Claude read it as: keep the general part free of any one booking system, so Mews and the others plug in the same way, and build nothing for Mews yet. Claude created CRE-19 and built it. A general part connects a hotel, sends its codes, takes in booking updates (each once, and in order) and catches up on lost ones. A Vayada plug in one file covers Vayada's approval page, code calls, signed booking updates and catch-up list. A pretend Vayada follows the contract, with a booking page and buttons for staff, and the admin has Connect, Disconnect, Send codes and Check for missed bookings. Creator Links stores each hotel's Vayada login encrypted. The type check, 53 tests and 24 end-to-end checks against the pretend Vayada passed on a production build. Building it turned up four small gaps in the contract, listed in the build plan.
37. Flamur said yes to saving it in git (one commit, not pushed).
38. Claude asked whether to start step 3: approving each commission after the stay, then billing the hotel and paying the creator. Flamur: "+yes", then "proceed".
39. Claude created CRE-20 and built it. A booking's commission is approved 14 days after its check-out date, unless it was cancelled, a no-show, or its code was taken off. The admin's new Billing page bills a month once it's over: one invoice per hotel and one payout per creator, per currency, for every commission approved by the month's end and not billed before. Each commission is fixed when billed. Invoices and payouts are pages to print or send, and each is marked paid by hand. The creator's share is a new setting per hotel, because the split is still Flamur's call (CRE-8), and creators' payout details are stored encrypted. The type check, 65 tests, and the end-to-end checks for steps 1, 2 and 3 (15, 24 and 17 checks) passed on production builds. Not done yet: a legal invoice (company details, VAT, payment terms), credit notes, automatic payouts, tax forms, and pages where creators and hotels see their own numbers.
40. Flamur said yes to saving it in git (one commit, not pushed).
41. Claude warned that all of it was only on this laptop, and asked whether to put it on GitHub as a private repo. Flamur said yes. Claude checked the history for secrets (none) and created [FlamurMaliqi/creator-links](https://github.com/FlamurMaliqi/creator-links), private, under Flamur's own GitHub account, the one Keyfit picks for this project. It holds both branches: `main` has only the first notes, and `vayada-first-hotels-perk-a7ce7746` has everything built so far.
42. Claude pointed out that GitHub's front page still showed only the first notes. Flamur said yes to moving the built work into `main`. `main` hadn't changed since the branch started, so Claude moved it forward to the branch, with no merge: both now hold the same work, on the laptop and on GitHub.
43. Claude pointed out that a first hotel can't try Creator Links while it only runs on this laptop, and asked whether to suggest where to put it online. Flamur said yes. Claude suggested Render, with everything in Frankfurt so the data stays in the EU: the app, the database and the daily check for missed bookings, in one Creator Links account, for about $15 a month. Render's free plan sleeps after 15 quiet minutes and takes about a minute to wake, so a guest would wait. Vercel costs at least $20 a month and needs extra code for the daily check.
44. Flamur asked what it's for. Claude: so guests and Vayada can reach Creator Links at any time. Flamur: "we dont need to put it online yet". It stays on the laptop, and decision 6 in the build plan stays open.
45. On 15 November, Flamur came back after two weeks and asked for the status, what's built, what's left and the current user flow. Claude walked through the flow. Its first step said "its Vayada booking page", and Flamur asked why Vayada. Claude: Vayada is the only booking system Creator Links knows so far, and each system puts the code into its booking page in its own way.
46. Claude asked whether Flamur wants to add hotels that don't use Vayada for the first test. Flamur: "yes". Claude added an "Other booking system" choice to the admin. Creator Links can't connect to these systems, so the code is made there by hand and bookings are typed in. If the booking page's address has {code} in it, like https://hotel-alpina.ch/book?promo={code}, the creator's link fills the code in there; otherwise the link opens the booking page and the guest types the code. The type check, the build, 70 tests and 18 end-to-end checks passed. Not committed yet.
47. Flamur said they had expected Creator Links to connect to the other booking systems. Claude: that's the goal, and each system plugs in the same way as Vayada, but each one has to approve us first. Claude listed the five ways (app connection, the hotel pastes a key, copied booking emails, a Google tag, the guest forwards the confirmation) and said none is built yet. Flamur asked whether an email add-on could forward booking emails for each hotel. Claude: not needed, because these booking systems have a setting for a copy address; a Gmail or Outlook add-on would need Google's yearly paid security check, often hits Outlook's block on forwarding outside, and needs the whole inbox.
48. Flamur asked for a list of each way and its booking systems, for their cofounder's outreach. Claude published the Superset page [Booking systems to contact](https://app.superset.sh/page/booking-systems-to-contact-l3w8wz), from the 29 October research: which companies to contact (Mews and Cloudbeds first, then SiteMinder Exchange and Apaleo, then OPERA Cloud, Beds24 and WebHotelier), and which ways need nobody's approval. It notes that partner forms ask for a company name and website, which aren't decided yet (CRE-6).
49. Claude walked Flamur through the page. Flamur: "we want to do the small wins first of all". Claude named them: copied booking emails and pasted keys, which need nobody's approval, plus the "Other" choice that works by hand today. Claude suggested applying to Mews and Cloudbeds on the side, and asked whether to start building the email copies.
50. Flamur: the list is for the GTM cofounder, who reaches out to hotels and sells depending on the PMS they use. Claude rewrote the page as "Selling by booking system" (same link, version 2): how to find a hotel's system from its Book button, then for each system what we can offer, what the hotel does once, and where we are. It says plainly that every hotel runs by hand today, asks for 1 Mews and 5 Cloudbeds test hotels, and keeps the list of companies we apply to at the end. The build of the email copies still waits for Flamur's go.
51. Claude asked again whether to start building the email copies. Flamur asked how Claude knows how to build them. Claude: the research says where each system's copy setting is, but not what the emails look like. It needs a real sample booking email from each system and an email address on our own domain (CRE-6), and each system gets tested with a real booking first.
52. Flamur asked whether SiteMinder and the other email-copy systems also have app stores. A web search found routes for most: SiteMinder's Hotel App Store and SiteMinder Exchange, Cloudbeds' and Beds24's marketplaces, RMS's Module Market, HotelRunner's API, two STAAH partner programs that may not fit, and no public route for Guestline. Claude explained: email copies work right away, we apply to the app stores at the same time, and hotels switch once a system approves us. Flamur said yes to adding them to the list: Claude created CRE-21 (Beds24, RMS, HotelRunner, STAAH, Guestline), added Little Hotelier and SiteMinder's app store to CRE-15, and updated the build order in strategy.md and the project overview.
53. Flamur asked whether email copies work for every booking system. Claude: for most. Systems with a copy setting work directly; for others the hotel can usually set a forwarding rule in its own email (some company Outlook accounts block it); Mews won't work this way and needs the app. Claude asked whether to check the other systems on the list; no answer yet.
54. Flamur's new idea: a bot on each creator's social media that answers "where did you book this?" with the creator's link. Claude: possible and in line with the main rule. Instagram allows automatic replies to messages and comments (our own bot needs Meta's review); TikTok allows automatic replies to messages, but mostly not messages to commenters. Small win: creators already using ManyChat can put their link in it today. Flamur said yes to noting it for later: CRE-22, Backlog, not approved to build.
55. Flamur said yes to checking the other systems for email copies. Web search: no for Mews (emails go to the guest; Zapier could bridge) and OPERA Cloud (only a per-booking copy). Unclear for Apaleo, WebHotelier, SynXis, D-EDGE, Profitroom, RoomRaccoon and Net Affinity; Profitroom and RoomRaccoon email the hotel itself, so the hotel could forward. No copy setting found for Lodgify, Guesty or Hostaway, which use a pasted key anyway. Details and sources are in a comment on CRE-10.
56. Flamur said yes to adding the email-copy results to the sales page (version 4: groups "best", "not sure: ask the hotel", "needs our app", holiday rentals). Flamur then noticed the simpler page had dropped important details.
57. Flamur: ideally we have every booking system, the connection we want with each, and how long it takes. Claude added "Every booking system: our plan" under the simple table (version 5), with now, later, how long until automatic, and what each waits on, plus "What every hotel gets". Times: email copies about 2 weeks (Claude's estimate, counted from having our website name and a first sample email; a few days per further system), SiteMinder Exchange about 2 months, Cloudbeds about 2–3 months plus 5 test hotels, Mews about 1–2 months plus 1 test hotel, Google tag 2–3 weeks of review, holiday-rental keys about 1 week each; the rest not known yet.
58. Flamur asked to sort the list by way of hearing about bookings, with a difficulty level for each. Claude regrouped the page (version 6), easiest first: by hand (easy, works today), email copies (easy, about 2 weeks), pasted key (easy, about 1 week each), our own Vayada connection (medium, waits on Vayada's half), Google tag (medium, 2–3 weeks of Google review, misses guests who refuse cookies), guest forward with QR scan (medium, not planned), app connection (hard, 1–3 months per company, some with test hotels). Each way has a short explanation and its booking systems.
59. Flamur asked to delete "by hand" and "the guest forwards their confirmation" from the list of ways. Claude removed both from the page (version 7) and renumbered: 1 email copies, 2 pasted key, 3 our own connection, 4 Google tag, 5 app connection. The simple table at the top still says hotels without a connection send their creator bookings once a month. CRE-11 (guest forward) is unchanged until Flamur says whether it's off the plan.
60. Flamur said yes to removing guest forwarding from the plan completely. Claude canceled CRE-11 and took it out of strategy.md, the build plan and the project overview. Hotels on systems with no other way send their creator bookings by hand until an email copy or an app works.
61. Flamur asked how we track cancellations with email copies. Claude: the system's cancellation email, where we get a copy; the 14-day wait after check-out (built); and a monthly check where the hotel marks cancelled or no-show bookings before the bill, with unmarked ones counting as stays.
62. Flamur said yes to adding the hotel's monthly check to the plan. Claude created CRE-23 and added it to strategy.md and the project overview. If everything is right, the hotel does nothing, which keeps the "nothing to do each month" must-have. The deadline is still open.
63. Flamur asked for the bigger picture. Claude summed up the idea, the five ways to hear about bookings, what happens after the stay, what's built (all only on the laptop), the GTM sales page, and what waits on Flamur, with the name and website (CRE-6) first.
64. Flamur asked how cancellations work with email copies. Claude: where the system copies cancellation emails, we mark the booking cancelled by ourselves; some systems only copy new bookings, so each one gets a test booking and cancellation; anything missed is caught by the hotel's monthly check, and nothing is paid until 14 days after check-out. Flamur said yes to the timing: the list on the 1st, marking until the 7th, the bill on the 8th (CRE-23, strategy.md, project overview).
65. Flamur said yes to saving everything on GitHub: commits 5c94898 (the "Other booking system" choice) and 57df5f9 (the docs and the sales page), pushed to the branch and to main. Flamur asked for the page to share with the sales person, then asked for it simpler: just each connection option and its booking systems. Claude cut the page down to that (version 9); the longer versions stay in the page's history.

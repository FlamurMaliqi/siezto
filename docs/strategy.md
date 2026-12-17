# Strategy

Settled with Flamur on 2026-10-29. When a decision changes, update this file and the overview of the "First hotels" project in Linear.

## Changes since 2026-10-29

From the planning chats on 2026-10-30, 31, 2026-11-15, 19, 20, 24 and 30, and 2026-12-01, 02, 03, 04, 05, 06, 07 and 17. Decided: the Vayada point, the go for steps 1, 3 and Siezto's side of step 2, what the commission is on, the cookie as a later extra, hotels outside Vayada in the first test, small wins first, dropping guest forwarding, the hotel's monthly check, skipping the name for now, the go for Vayada's side of step 2, the email copies, the pasted keys, the perk page behind a setting, the monthly check and hotel setup, dropping matching by the guest's email, the booking system's check-out winning over the hotel's mark, how hotels sign in, combining what's built, building the Instagram bot before money questions, a marketplace where we bring the creators, the website first, "comment BOOK" creators first, the name Siezto, with its domain, the rename, and free hosting for the app. The rest is direction or advice. Full notes: [planning-notes-2026-10-30.md](planning-notes-2026-10-30.md), also a document in the Linear project.

- **Start small.** Flamur doesn't want to cover 100% of hotels at first. Start with the easiest way to hear about bookings and grow from there.
- **Vayada (decided 2026-10-30).** Siezto is a standalone tool and does all of the work: creators, links, codes, which creator sent the guest, commissions and payouts. Vayada is just its first connection partner, like Mews and the others later. How that connection works isn't decided yet. Vayada's marketplace is completely removed, so Vayada has no creators. Some hotels use Vayada's booking page today.
- **Recommended first step (not approved):** start with the Vayada connection, for the hotels on Vayada's booking page. The guest still books on the hotel's own booking page, we see every booking and cancellation without anyone's approval, and those hotels can be the pilots. Mews comes next for hotels outside Vayada (1 pilot hotel, a code per creator), then the other ways.
- **Step 1 built (decided 2026-10-31).** Flamur gave the go to build Siezto itself, step 1 of the build plan. It's in this repo (CRE-18) and runs on a laptop. The test with a real Vayada hotel is still to do.
- **Step 2, Siezto's side, built (decided 2026-10-31).** Flamur gave the go on one condition: don't build it too specific to one booking system. The general part works the same for every booking system, and only one file is about Vayada, so Mews and the others plug in the same way. It's tested against a pretend Vayada (CRE-19). Vayada's side is a small project in Vayada's Linear and waits for a go.
- **Step 3, billing by hand, built (decided 2026-10-31).** Commissions are approved 14 days after check-out. Each month, Siezto makes one invoice per hotel and one payout per creator, and the money moves by hand for now (CRE-20). How much of the commission the creator gets is a setting per hotel, the creator's share, until Flamur decides the split (CRE-8).
- **Hotels outside Vayada in the first test (decided 2026-11-15).** Flamur wants to add hotels that don't use Vayada too. The admin has an "Other booking system" choice for them. Siezto doesn't connect to these systems, so the code is made there by hand and the bookings are typed in. The creator's link fills in the code if the booking page's address has a place for it ({code}); otherwise the guest types it in.
- **Small wins first (decided 2026-11-19).** Start with the ways that need nobody's approval: copied booking emails (SiteMinder, Little Hotelier, Guestline, STAAH, RMS, HotelRunner, and Cloudbeds and Beds24 until their apps are approved) and pasted keys (Lodgify, Guesty, Hostaway). Outreach goes to hotels on those systems, using the page "Selling by booking system". Claude suggested applying to Mews and Cloudbeds on the side, since their approval takes weeks.
- **Guest forwarding dropped (decided 2026-11-19).** The guest forwarding their booking confirmation, with a QR scan at check-in, is off the plan (CRE-11 canceled). Hotels on systems with no other way send us their creator bookings by hand until an email copy or an app works.
- **The hotel's monthly check (decided 2026-11-19).** Email copies don't always report cancellations. Before each monthly bill, the hotel gets a list of its creator bookings and marks any that were cancelled or didn't show up; anything not marked counts as a stay. If everything is right, the hotel does nothing. The list comes on the 1st, the hotel can mark bookings until the 7th, and the bill goes out on the 8th (CRE-23).
- **The name: Siezto (decided 2026-12-02).** On 2026-11-19 Flamur skipped the name, and the email copies started with a temporary address from the email service. On 2026-12-02 Flamur chose **Siezto**, from "siesta", because its .com was free: siezto.com was still free that day, and a web search found nothing else using the name. A first trademark search the same day found no Siezto anywhere: not in TMview, which covers the EU, the UK, Switzerland and other offices, nor at the US office; a lawyer can do the full check with the legal check (CRE-17). Flamur bought siezto.com at Cloudflare on 2026-12-03, under Flamur's personal account for now, since there's no company yet; Cloudflare can move it to a company account later, with both accounts confirming. It renews on 2027-12-03. On 2026-12-03 Flamur said yes to the rename (CRE-6): the code and the docs now say Siezto. The dated planning notes and research pages keep the old name, and so do the folders, the Superset project and Vayada's screens for now. On 2026-12-04 the Linear workspace and team became Siezto (the address stays linear.app/creator-links, and the team key stays CRE), and the GitHub repo became FlamurMaliqi/siezto.
- **First outreach: creators who already do "comment BOOK" (decided 2026-12-06).** Many travel creators on Instagram ask followers to comment a word like "BOOK", and a tool (often ManyChat) sends the link by private message. Flamur asked to target them, and they are the first creators we reach out to. They already sell with links and their followers already book from them. Their link often goes to Booking.com or Expedia, which pay the creator only a small cut; Siezto can pay more and still cost the hotel less than a booking site. They keep their tool and swap in their Siezto link. Siezto's own Instagram bot already answers comments by private message, so reacting to a set word like "BOOK" would be a small addition later. For now they're found by hand on Instagram, with no scraping.
- **The website first (decided 2026-12-05).** Flamur left Timo's guide and the lists of hotels and creators out for now, and said yes to the website: one page at siezto.com, in English, mainly for hotels, with a short part for creators. It says hotels pay only for completed stays and less than booking sites charge, with no prices yet. "Talk to us" opens an email to hello@siezto.com. It's static and free on Cloudflare, where the domain is, with no cookies or analytics; the code is in `site/`. The Siezto app goes online later, when the first hotel says yes. On 2026-12-06 Flamur found it didn't look like hospitality, so it was redone like a boutique hotel's website: a full-screen pool photo, serif headings, and a phone showing a follower commenting BOOK and getting the link to the hotel's own website. On 2026-12-07 Flamur didn't like the dark colors, so it's always light now, also on devices in dark mode: white and soft sand, with orange buttons. It went online at siezto.com and www.siezto.com on 2026-12-07, from Flamur's personal Cloudflare account. The same day Cloudflare's Email Routing was turned on: hello@siezto.com forwards to Flamur's own Gmail.
- **The app online for free, for now (decided 2026-12-17).** To test with Vayada's test hotel, Flamur wanted the app online properly rather than through a laptop tunnel. He asked for the cheapest way, and said yes to free hosting first: Render's free plan (Frankfurt) for the app and Neon's free Postgres (Frankfurt) for the data, both under Flamur's personal GitHub login. It's at https://app.siezto.com, from the branch `cre-vayada-partner-restart`, and the admin needs its password. The free app sleeps when unused, so the first visit after a pause takes up to a minute, and no daily jobs run there yet (the monthly check, token renewals, reading websites again). When the first real hotel says yes, it moves to a small Hetzner server for about €5 a month, with the daily jobs; that move waits for Flamur. The secrets are in the Keychain under `siezto-env`. The same day, the live test with Vayada's test hotel passed there: connecting, the code made in Vayada, and a booking and its cancellation reported with valid signatures (CRE-28).
- **A marketplace: we bring the creators, and Timo sells to hotels (decided 2026-12-04).** Hotels pay, only after a guest stayed; creators pay nothing and earn. Flamur called it a marketplace problem: a hotel only gets bookings once creators promote it, so Siezto brings the creators (perhaps first from Fluencify) and offers them to hotels, and Timo sells to the hotels. Flamur asked to set everything up so Timo can sell it. The price is still open (CRE-8).
- **Building in parallel (decided 2026-11-19).** Flamur gave the go for Vayada's side of step 2 (Vayada's project P-VAY-32, handed to the Vayada coordinator), the email copies (CRE-10), and the pasted keys: the shared part with Lodgify (CRE-24), Guesty (CRE-25) and Hostaway (CRE-26). Each one runs in its own Superset workspace and branch; Guesty and Hostaway research first and build once the shared part exists. Nothing merges into main without Flamur.
- **Matching by the guest's email dropped (decided 2026-11-19).** Each creator has their own code, and every way we hear about bookings shows the code, so the code tells us which creator sent the guest. The perk page has no email step (CRE-12 canceled; its 14-day approval is built in CRE-20). This replaces the email step in "The design" below.
- **Perk page behind a setting (decided 2026-11-19).** Each hotel can show the perk page or not; it's off by default. Off, the link goes straight to the hotel's booking page as today; on, the guest first sees the creator, the discount, the perk and the code, with a button to the hotel's own booking page that fills in the code where it can. The page stores nothing on the guest's device (CRE-5, built). The monthly check (CRE-23) and hotel setup (CRE-9) got the go the same night, each in its own workspace; hotel setup starts with finding a hotel's booking system from its website.
- **The booking system's check-out wins (decided 2026-11-20).** If a connected booking system, like Vayada, reports that the guest checked out, the booking earns its commission even if the hotel marked it cancelled or "didn't come" in the monthly check. In every other case, the hotel's mark wins. The reason: the hotel saves money by marking a stay that happened (CRE-23).
- **How hotels sign in (decided 2026-11-20).** Hotels sign in to Siezto's own website with no password. The hotel types its email address and gets an email with a link and a 6-digit code: the link works on the same device, the code on any other. It then stays signed in on that device for 30 days. Hotels only need this for the setup pages (CRE-9); the monthly check email keeps its own private link.
- **Everything built so far is combined (decided 2026-11-20).** The email copies (CRE-10), the pasted keys for Lodgify, Guesty and Hostaway (CRE-24 to CRE-26), the monthly check (CRE-23), the perk page (CRE-5) and part 1 of hotel setup, finding a hotel's booking system from its website (CRE-9), were each built in their own workspace, then combined on one branch, `flamurmaliqi2811/combine-finished-work`, with all 242 tests passing. All of it is tested on pretend systems only. Flamur said yes to putting it into main, and it went to GitHub the same day. Real tests need Flamur's accounts and keys, listed on each ticket.
- **Hotel setup pages built (2026-11-21).** For now only hotels we invite can sign in: the admin types the hotel's email and clicks Invite, because the commission isn't decided yet (CRE-8). Signed in, the hotel sets itself up in four steps: its website (we find its booking system), only the steps for that system, the monthly check email, and the perk page on or off (CRE-9). Next.js was updated to 16.4.6 at the same time, for its security fixes.
- **Instagram bot first, money later (decided 2026-11-24).** Flamur wants to build the bot that answers followers' hotel questions in a creator's Instagram comments and messages, and leave money and sales questions for later (CRE-22). The AI works out which hotel a follower means from the post or the message, and asks when unsure; the creator sets nothing up per post. It answers only from a fact sheet the AI writes from the hotel's own website, plus the creator's tips, and our code adds the creator's link and an "automatic answer" label. Suggested defaults: it answers right away, and messages are deleted after 30 days. TikTok is left out: its messaging is blocked in Europe. Plan: [instagram-bot-plan.md](instagram-bot-plan.md). Flamur gave the go on 2026-11-30, and two workspaces built it on a pretend Instagram and a pretend AI only: one the hotel fact sheet, the other the creator pages and the bot. All 359 tests pass, and Flamur said yes to putting it into main (2026-12-01). Before a real test: Meta says new apps get its "Unified Login" instead of Instagram Login, so Flamur said yes to building that version too, and a setting picks either (in main since 2026-12-01, 382 tests passing); Meta only sends messages to a published app, and publishing needs a Business Verification with our company name (CRE-6); and until Meta's review, only accounts added to the app as testers can talk to the bot.
- **What the commission is on (decided 2026-10-31).** Creators earn a percentage of the room price only, never of extras such as breakfast. How much is still open (CRE-8).
- **A cookie on Vayada, as an extra for later (decided 2026-10-31).** On Vayada's booking page, a cookie may remember a creator's click, but only after the guest agrees to cookies. Then a guest who comes back later without the code still counts. The code stays the main way. Details are in the build plan; a lawyer checks it first (CRE-17).
- **Vayada connection (recommended, not approved).** Siezto makes a discount code for each creator in Vayada, and the creator's link fills it in on Vayada's booking page, so the guest types nothing and gives no email. Vayada tells Siezto about each booking that used one of these codes, and later whether it was cancelled, a no-show or checked out. For that, Vayada adds a small partner connection, like the ones Mews and Cloudbeds offer: a hotel connects Siezto once, Siezto can make codes, and Vayada sends booking updates. Nothing about creators goes into Vayada. Vayada already has the codes, links that fill them in and booking statuses; the partner connection and the updates are new (checked on 2026-10-30, details in the planning notes). Build plan: [vayada-connection-plan.md](vayada-connection-plan.md).
- **App stores checked:** none of the 1,009 Mews apps or 502 Cloudbeds apps pays creators for bookings on the hotel's own website. ddriftt (Mews) comes closest, but its guests book on the creator's page.

## The idea

Creators and influencers share a link or code. When a guest books directly on the hotel's own website, the creator earns a commission. The name is Siezto, chosen on 2026-12-02; until 2026-12-03 the working name was "Creator Links".

This started as a separate venture with no Vayada code, data or accounts. On 2026-10-30 Flamur decided it stays a standalone tool that Vayada connects to directly (see above).

## Must-haves

- The hotel sets it up in about 10 minutes, once. Nothing to do each month.
- No switching PMS, channel manager or booking engine.
- The guest books on the hotel's own booking page, with as little friction as possible.
- It works for nearly every hotel and runs as automatically as possible.
- Creators are paid only after the guest has stayed.

## Rejected

- **Our own booking page as an extra sales channel** in the hotel's channel manager (Wink's model). Tracking would be exact, but the guest wouldn't book on the hotel's website.
- **A read-only "mirror" of the hotel's bookings through Channex.** Booking.com allows one connection per property, Channex only sees hotels connected to Channex, and a channel manager mostly sees OTA bookings, not direct ones.
- **Each of these on its own:** a code per creator plus a monthly list, a pasted script, or waiting for app-store approvals.
- **Logging in with a hotel's staff password and automating its system.** It breaks the terms (Cloudbeds bans robots and password sharing), and two-factor login blocks it.

## The design (recommended, not yet approved to build)

1. The hotel creates one code-protected "creator rate", for example BREAKFAST. One code for all creators, not one per creator.
2. A creator shares a link. It opens a page for that hotel with the creator's perk.
3. The guest types their email and gets the code, also by email.
4. A button opens the hotel's own booking page with the dates and the code filled in. The code unlocks the creator rate, so the booking carries it.
5. We hear about the booking through one connection for that hotel's system (list below). The guest's email tells us which creator sent them.
6. The commission is approved 14 days after checkout, unless the hotel flagged a cancellation or no-show.
7. We bill the hotel monthly and pay the creator.

Setup: the hotel types in its website, we find its booking system from its Book button, and it sees only the two steps for that system, with screenshots. A test booking confirms it works.

Where codes can be created automatically (Vayada, Mews, WebHotelier, Beds24, Mirai), each creator can get their own code and the email step can be skipped.

How we hear about bookings, per system:

- **Vayada:** the first connection partner. Siezto makes the codes and Vayada sends booking updates, so there's no email step and nobody else's approval is needed (see above).
- **Mews:** its marketplace app, because Mews can't email outside addresses. Stays and cancellations come in automatically.
- **Cloudbeds:** its marketplace "Connect app". Automatic.
- **Apaleo, OPERA Cloud, Beds24:** their app store or partner connection. Automatic.
- **WebHotelier:** an API account and webhooks. Automatic.
- **SiteMinder, Little Hotelier:** our address in "Reservation confirmation CC e-mail", and SiteMinder Exchange later. Stays are assumed unless the hotel flags them.
- **Guestline, STAAH, RMS, HotelRunner:** our address on booking notifications. Assumed unless flagged.
- **SynXis, D-EDGE, Profitroom, RoomRaccoon, Net Affinity:** a tag installed through "Sign in with Google", if the engine reports bookings to Google Analytics. Assumed unless flagged.
- **Lodgify, Guesty, Hostaway:** the hotel pastes an API key, and webhooks tell us the rest.
- **Anything else:** ask whether the system can send booking email copies; otherwise the hotel sends us its creator bookings by hand. (Guest forwarding was dropped on 2026-11-19.)

Every big player assumes the stay happened unless the hotel objects: Google gave hotels 45 days, Sojern closes each month on the 8th, Awin approves automatically.

### Why no cookies

France's regulator (CNIL) says cookies used to pay affiliates need consent, and France's top court upheld that in 2022 (Conseil d'État no. 452668). The UK regulator says the same. The EU's data protection board says even tracking links count (EDPB Guidelines 2/2023).

Our design stores nothing on the guest's device. The guest gives us their email to get a perk, and we match it on our servers. That's our reading, not legal advice: a lawyer checks it before launch.

One exception is planned for later: on Vayada's booking page, a cookie may remember the creator's click, but only after the guest agrees to cookies (see "Changes since 2026-10-29").

### Risks

- The guest books with a different email. Match on name and dates; if that fails, no creator gets it.
- The code leaks to coupon sites. Unmatched bookings show it, and the hotel can change the code.
- Copied emails look different in every system. Test each system with a real booking first.
- Cancellations made inside the hotel's system may never email us. The 14-day window and the hotel's flag button cover it.
- The email step loses some guests. Test with and without it.

## Build order (proposed, not approved)

1. What works without anyone's approval: the perk page with the email step, links that fill in the code, the setup wizard, reading copied booking emails with AI, approval 14 days after checkout, hotel billing and creator payouts.
2. Apply early, because approvals take weeks: Mews, Cloudbeds (CRE-14), Apaleo, and SiteMinder Exchange (about 60 days, then 33 hotel systems; CRE-15). Added on 2026-11-19: Beds24, RMS, HotelRunner, STAAH and Guestline (CRE-21). Their hotels start with booking email copies and switch to the app once approved.
3. Google's app review for the "Sign in with Google" tag install, about 2–3 weeks.

### What Mews and Cloudbeds need from us

Both are free.

- **Mews:** a partner ID and a short form, then a build on Mews' demo system, a certification form, a 48-hour demo run, and 1 real pilot hotel for 2 weeks.
- **Cloudbeds:** a test account, approval of the idea by their partner team, and their connectivity agreement (sometimes an NDA). Then an app page, a help article and marketing material, a 60-minute certification call, and 5 real pilot hotels for 2–4 weeks. After launch, urgent fixes are due the same working day.

The hardest part is the pilot: we have to bring one Mews hotel and five Cloudbeds hotels ourselves.

## Market

- Creators already earn from hotel bookings, almost only through OTAs: Expedia up to 4% (7 days, same device), Agoda 4% capped at $10, Trip.com up to 7%, TikTok Go about 5%. Hotels pay Booking.com 15%, or 18% as "Preferred".
- Stay22 is the biggest creator travel tool: $122M raised in Feb 2026, 5,500+ creators, over $1B booked in 2025. It sends guests to OTAs only.
- Closest rivals: Wink (an extra channel in 11 channel managers, bookings on Wink's own page, 10% to the creator and about 15% in total), Hoteliate (the same pitch, names only two connected systems), ShopMy (chains and selected boutique hotels, 5–15%), Fora (creators become travel agents) and ddriftt (in the Mews app store: creators share hotel links, guests book on the creator's page and the booking lands in Mews; 15% reported, unconfirmed).
- Watch: Cloudbeds already charges commission on direct bookings its marketing brings in, and Clock PMS+ has influencer codes.
- Why hotels care: direct bookings average $516 against $312 on OTAs, and direct guests cancel half as often (10.6% against 21.8%). OTAs took 63.4% of independent hotels' bookings in 2025.
- Example: a hotel paying 10% on completed stays (8% to the creator, 2% to us) still pays 5 points less than Booking.com's standard rate.

## Rules that matter

- **EU:** Booking.com may not stop hotels selling cheaper on their own site (Digital Markets Act, since November 2024), so creator-only prices are fine. **UK:** OTAs may still forbid lower public prices; offer a perk instead. **US:** no ban; check each OTA contract.
- Creators must label paid links. Build the label into the creator's tools.
- Reading bookings makes us a data processor for each hotel, so every hotel signs a GDPR contract with us.
- Paying creators: Stripe Connect pays across borders only between the US, UK, EEA, Canada and Switzerland; elsewhere use Trolley, Tipalti, Wise or PayPal. Collect tax forms at signup, and ask a tax adviser about the EU's DAC7 reporting.

## Open questions

- Which region first? That decides which booking systems matter.
- Hotels only, or holiday rentals too?
- Could Fluencify's creators seed the first hotels?
- What do we charge: a share of each stay, a monthly fee, or both?
- Which hotels can be the pilots?
- Start with the Vayada connection, for the hotels on Vayada's booking page?
- Build the Vayada connection as planned in [vayada-connection-plan.md](vayada-connection-plan.md)?
- Where do the creators come from, now that Vayada's marketplace is gone? The first outreach goes to creators who already do "comment BOOK" (2026-12-06).
- Our own booking page as an extra channel next to the hotel's website: later, or never?

## Research

Both pages were written on 2026-10-29. Where they differ, the tracking page is newer and wins.

- Market research: https://app.superset.sh/page/creator-links-for-hotels-ea1ksp (page id `2f3d7cbf-d7bc-47ba-b528-fdfbb1a98f6b`, source [research/creator-links-for-hotels.html](research/creator-links-for-hotels.html))
- Tracking deep dive: https://app.superset.sh/page/tracking-creator-bookings-g62lgq (page id `874b0418-8c40-4de6-9d6d-b27bca301afd`, source [research/tracking-creator-bookings.html](research/tracking-creator-bookings.html))
- Selling by booking system, for hotel outreach: https://app.superset.sh/page/booking-systems-to-contact-l3w8wz (page id `374b172c-276b-4a7b-a5ba-12006de55687`, source [research/booking-system-outreach.html](research/booking-system-outreach.html))
- App store scan, 2026-10-30: every app in the Mews and Cloudbeds stores, in [research/mews-cloudbeds-app-store-scan-2026-10-30.csv](research/mews-cloudbeds-app-store-scan-2026-10-30.csv). Findings are in the planning notes.

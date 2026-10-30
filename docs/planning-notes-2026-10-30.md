# Planning notes, 29–30 October 2026

Planning chat between Flamur and Claude, after the research chat. Nothing was built, and no tickets changed. Flamur's new direction was added to [strategy.md](strategy.md), AGENTS.md and the Linear project overview, all marked as not final. The same notes are in Linear: project "First hotels", document "Planning notes, 29–30 October 2026" (https://linear.app/creator-links/document/planning-notes-29-30-october-2026-89767914a944). Read this before continuing.

## Where we stopped

Open question to Flamur: **should we start with the hotels that already use Vayada's booking page?** Flamur confirmed that hotels use Vayada's booking page today, then paused the planning before answering.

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
- Vayada had an affiliate (creator commission) feature. Its old version was retired in September 2026 (VAY-1499, VAY-1500). The booking page still records referral clicks, using cookies. Our design avoids cookies.
- A September 2026 working design (VAY-1056, "Shared affiliate interface and Marketplace journey") described the same idea as Creator Links: creators should earn even at hotels that don't use Vayada's PMS or booking page. It treated the Marketplace as the creators' home, and the Marketplace has since been removed.

## Explanations that worked for Flamur

Flamur understood the design best as one concrete example (hotel code BREAKFAST, creator Mia, guest sara@mail.com). Key points Flamur asked about:

- **The code alone isn't enough.** It only unlocks the creator price or perk. The booking stays inside the hotel's system, which we can't see, and every creator shares the same code. The guest's email tells us which creator sent them, and one of the four ways tells us the booking happened.
- **Why four ways:** each booking system allows different ones: an app, a copy of the booking email, a Google tag, or the guest forwarding their confirmation. Each hotel uses only one, picked from its booking system during setup.
- **Guest forward in detail:** the guest forwards the confirmation to get the perk, AI reads it, and we send a voucher with a QR code. Staff scan it at check-in, which proves the stay. The downside is that some guests won't forward it.

## Open questions for next time

1. Start with hotels on Vayada's booking page? (Pending.)
2. What exactly does "not separate from Vayada" mean? After that, rewrite the Vayada rule in AGENTS.md, docs/strategy.md and the project overview, and decide whether the work moves to Vayada's Linear.
3. Where do the creators come from now that the Vayada marketplace is gone? (CRE-8)
4. When Mews comes: which Mews hotel can be the 2-week pilot? (CRE-7, CRE-14)
5. Our own booking page as an extra channel: later, or never?
6. Should we build the booking-email copy alongside?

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

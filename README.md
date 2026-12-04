# Siezto

Siezto was called Creator Links until 2026-12-03. The folders, the Superset project and the Linear address (linear.app/creator-links) still use the old name.

Affiliate links and codes so creators and influencers earn commission on hotel bookings made directly on the hotel's own website. The hotel sets it up in about 10 minutes and keeps its own systems.

- Strategy and decisions: [docs/strategy.md](docs/strategy.md)
- Build plan: [docs/vayada-connection-plan.md](docs/vayada-connection-plan.md)
- Research: [docs/research/](docs/research/), also published as Superset pages
- Tasks: the "Siezto" Linear workspace (tickets `CRE-…`)
- Agent guide: [AGENTS.md](AGENTS.md)

## What's built

Step 1 of the build plan (CRE-18): an admin for hotels, creators, codes, links and bookings, plus the creators' links themselves. A link like `<site>/mia-hotel-alpina` sends the guest to the hotel's booking page with the creator's code filled in (on Vayada: `/book?promoCode=MIA10`). It sets no cookie and only counts the click.

Step 2, Siezto's side (CRE-19): a hotel connects its booking system once, from the admin. Siezto then makes each creator's code there by itself, and the booking system reports the bookings that used one, and later whether they were cancelled, a no-show or checked out. The general part works for any booking system. Vayada is the first one, in `src/lib/booking-systems/vayada.ts`, built against a pretend Vayada until Vayada's side exists. Without a connection, codes and bookings can still be entered by hand.

Step 3 (CRE-20): a booking's commission is approved 14 days after its check-out, unless it was cancelled or a no-show. Once a month is over, the admin's Billing page bills it: one invoice per hotel and one payout per creator, each a page to print or send. The money still moves by hand, so each one is marked paid by hand. The hotel pays its commission on the room price only, and the creator's share of it is set per hotel.

Pasted keys (CRE-24): holiday-rental systems give the owner an API key, which the owner pastes into the hotel's page once. Siezto then hears about the bookings by itself, through a webhook address only for that hotel. Where the system can't make codes, the owner makes them there by hand. Lodgify is the first, in `src/lib/booking-systems/lodgify.ts`; what its API allows is in [docs/research/lodgify.md](docs/research/lodgify.md). Guesty (`guesty.ts`, [docs/research/guesty.md](docs/research/guesty.md)) and Hostaway (`hostaway.ts`, [docs/research/hostaway.md](docs/research/hostaway.md)) work the same way; neither can make codes, so the owner makes them by hand.

Copied booking emails (CRE-10): a hotel on another booking system, like SiteMinder or Cloudbeds, gets its own address and adds it to its booking emails. Siezto reads each copied email with AI and records the bookings that used a creator's code; anything unclear goes to a "Check by hand" list on the hotel's page. It runs against a pretend Postmark until there's an account. Details: [docs/booking-email-copies.md](docs/booking-email-copies.md).

The hotel's fact sheet (CRE-22): Siezto reads the hotel's own website with AI and notes short facts by topic, like whether breakfast is included or dogs are welcome, each with the page it came from, for the Instagram bot to answer followers from. The hotel checks and fixes them on `/hotel/facts`, an optional page next to its setup, and the admin can fix them on the hotel's page too. The website is read again each month by `npm run daily`, and facts fixed by hand stay.

Creators' own pages and the Instagram assistant (CRE-22): the admin invites a creator's email, and the creator signs in like a hotel, with no password. Their page shows their hotels, codes, links, clicks and bookings. On `/creator/instagram` they connect Instagram and turn on an assistant: when a follower asks about one of their hotels in a comment or a message, it works out which hotel, answers from the fact sheet and the creator's tips, and adds the creator's link and an "automatic answer" label. When it isn't sure, it sends nothing and the question waits on the creator's "Questions for you" list. It runs against a pretend Instagram and a pretend AI until there's a Meta app. What Meta's API allows: [docs/research/instagram.md](docs/research/instagram.md).

## Run it on a laptop

```sh
npm install
npm run dev
```

Then open http://localhost:3000/admin. The data lives in an embedded Postgres in `.data/`, so nothing else needs installing. The optional settings are in [.env.example](.env.example).

`npm test` runs the tests.

### Try the Vayada connection

In a second terminal, run `npm run fake-vayada`. It starts a pretend Vayada on http://localhost:4100 that follows [docs/vayada-contract.md](docs/vayada-contract.md), and `npm run dev` already points at it.

1. Add a hotel with Vayada as its booking system, and give a creator a link there.
2. On the hotel's page, click **Connect Vayada**, then **Allow** on the pretend Vayada's page.
3. Open the creator's link and book on the pretend booking page.
4. The booking shows up on the hotel's page. Cancel it or check the guest out on http://localhost:4100, and it changes there too.

### Try the Lodgify connection

In a second terminal, run `npm run fake-lodgify`. It starts a pretend Lodgify on http://localhost:4200, and `npm run dev` already points at it.

1. Add a hotel with Lodgify as its booking system, with the booking page https://checkout.lodgify.com/seaside/501/reservation, and give a creator a link there.
2. On http://localhost:4200, add the creator's code as a promotion, the way the owner would in Lodgify.
3. On the hotel's page, paste the API key shown on http://localhost:4200 and click **Connect Lodgify**.
4. Book with the code on http://localhost:4200. The booking shows up on the hotel's page; cancel it there, and it changes too.

### Try the Instagram assistant

The pretend Instagram plays one creator's account, @sara.travels, with a few posts and stories, and three followers.

1. In a second terminal, run `npm run fake-instagram`. It starts on http://localhost:4300, and `npm run dev` already points at it.
2. To try answers without an Anthropic key, start Siezto with the pretend AI that the pretend Instagram also plays: `ANTHROPIC_API_KEY=pretend ANTHROPIC_BASE_URL=http://localhost:4300/pretend-claude npm run dev`. It only knows the assistant's questions, so copied booking emails can't be read in that session.
3. In the admin, add a hotel named Hotel Alma, give a creator a link there, and click **Invite** next to the creator on the Creators page. Open the sign-in link from the Outbox.
4. Optional, for better answers: on the hotel's admin page, set its town to Lisbon and add a few facts, like "Breakfast is included."
5. On the creator's Instagram page, click **Connect Instagram**, then **Continue** on the pretend Facebook page, and turn the assistant on. That's Meta's Unified Login, which `.env.development` uses. To try Instagram Login instead, put `INSTAGRAM_LOGIN=instagram` in `.env.local`: the pretend Instagram plays both, and then shows its own **Allow** page.
6. On http://localhost:4300, act as a follower: comment on a post, send a message, reply to a story or share a post. The answer shows up in the chat there, and on the creator's Questions page.


# Creator Links (working name)

Affiliate links and codes so creators and influencers earn commission on hotel bookings made directly on the hotel's own website. The hotel sets it up in about 10 minutes and keeps its own systems.

- Strategy and decisions: [docs/strategy.md](docs/strategy.md)
- Build plan: [docs/vayada-connection-plan.md](docs/vayada-connection-plan.md)
- Research: [docs/research/](docs/research/), also published as Superset pages
- Tasks: the "Creator Links" Linear workspace (tickets `CRE-…`)
- Agent guide: [AGENTS.md](AGENTS.md)

## What's built

Step 1 of the build plan (CRE-18): an admin for hotels, creators, codes, links and bookings, plus the creators' links themselves. A link like `<site>/mia-hotel-alpina` sends the guest to the hotel's booking page with the creator's code filled in (on Vayada: `/book?promoCode=MIA10`). It sets no cookie and only counts the click.

Step 2, Creator Links' side (CRE-19): a hotel connects its booking system once, from the admin. Creator Links then makes each creator's code there by itself, and the booking system reports the bookings that used one, and later whether they were cancelled, a no-show or checked out. The general part works for any booking system. Vayada is the first one, in `src/lib/booking-systems/vayada.ts`, built against a pretend Vayada until Vayada's side exists. Without a connection, codes and bookings can still be entered by hand.

Step 3 (CRE-20): a booking's commission is approved 14 days after its check-out, unless it was cancelled or a no-show. Once a month is over, the admin's Billing page bills it: one invoice per hotel and one payout per creator, each a page to print or send. The money still moves by hand, so each one is marked paid by hand. The hotel pays its commission on the room price only, and the creator's share of it is set per hotel.

Copied booking emails (CRE-10): a hotel on another booking system, like SiteMinder or Cloudbeds, gets its own address and adds it to its booking emails. Creator Links reads each copied email with AI and records the bookings that used a creator's code; anything unclear goes to a "Check by hand" list on the hotel's page. It runs against a pretend Postmark until there's an account. Details: [docs/booking-email-copies.md](docs/booking-email-copies.md).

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

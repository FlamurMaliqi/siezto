# Creator Links (working name)

Affiliate links and codes so creators and influencers earn commission on hotel bookings made directly on the hotel's own website. The hotel sets it up in about 10 minutes and keeps its own systems.

- Strategy and decisions: [docs/strategy.md](docs/strategy.md)
- Build plan: [docs/vayada-connection-plan.md](docs/vayada-connection-plan.md)
- Research: [docs/research/](docs/research/), also published as Superset pages
- Tasks: the "Creator Links" Linear workspace (tickets `CRE-…`)
- Agent guide: [AGENTS.md](AGENTS.md)

## What's built

Step 1 of the build plan (CRE-18): an admin for hotels, creators, codes, links and bookings, plus the creators' links themselves. A link like `<site>/mia-hotel-alpina` sends the guest to the hotel's booking page with the creator's code filled in (on Vayada: `/book?promoCode=MIA10`). It sets no cookie and only counts the click. Bookings are entered by hand until the Vayada connection (step 2) reports them.

## Run it on a laptop

```sh
npm install
npm run dev
```

Then open http://localhost:3000/admin. The data lives in an embedded Postgres in `.data/`, so nothing else needs installing. The optional settings are in [.env.example](.env.example).

`npm test` runs the tests.

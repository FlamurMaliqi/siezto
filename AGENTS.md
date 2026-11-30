# Creator Links (working name)

Affiliate links and codes so creators earn commission on hotel bookings made directly on the hotel's own website. Read [docs/strategy.md](docs/strategy.md) first: it holds every decision made so far. Then read [docs/planning-notes-2026-10-30.md](docs/planning-notes-2026-10-30.md): where the last planning chat stopped.

## Working with Flamur

- Answer in short, plain English: 2–4 sentences, then one yes/no question in everyday words.
- Flamur often replies "explain simpler". Use one idea per sentence, no jargon, and at most four one-line steps.
- Explaining a plan is not a go. Build only after an explicit yes.
- Documents for other people go on Superset pages (`superset pages publish`), not Claude artifacts.
- When a decision changes, update docs/strategy.md and the Linear project overview.

## Linear

Workspace "Creator Links" (linear.app/creator-links), team key `CRE`, MCP server `linear_creatorlinks`. Never file this project's work in the Vayada workspace. The one exception: Vayada's own part of the connection (step 2) is a small project in Vayada's Linear, which Flamur decided on 2026-10-31: [Creator Links partner connection](https://linear.app/vayadacom/project/creator-links-partner-connection-db4407a5d1f8), VAY-2436 to VAY-2441. This project's sessions only see Creator Links' Linear, so after Flamur's yes, changes there go through an agent started in a Vayada workspace (`superset agents create`).

- The project "First hotels" holds the plan (its overview is the text of docs/strategy.md) and the tasks CRE-5 to CRE-17.
- [docs/vayada-connection-plan.md](docs/vayada-connection-plan.md) (also a Linear project document) is the build plan. Step 1, Creator Links itself, is built (CRE-18), and so are Creator Links' side of step 2 (CRE-19) and step 3, billing by hand (CRE-20). [docs/vayada-contract.md](docs/vayada-contract.md) says exactly what Vayada accepts and sends for step 2. Flamur gave the go for Vayada's side of step 2 on 2026-11-19 (handed to the Vayada coordinator workspace), and for the email copies (CRE-10) and pasted keys (CRE-24 to CRE-26), each in its own Superset workspace. The same night the perk page (CRE-5, behind a per-hotel setting), the monthly check (CRE-23) and hotel setup (CRE-9) got the go too, and CRE-12 was canceled. All of these except Vayada's side were built and then combined on the branch `flamurmaliqi2811/combine-finished-work` on 2026-11-20, tested on pretend systems only, and put into main the same day; part 2 of hotel setup, the hotel's own pages with sign-in, followed on 2026-11-21. Step 4 waits for Flamur's go. CRE-6, CRE-7, CRE-8 and CRE-17 are Flamur's own decisions and tasks.
- CRE-1 to CRE-4 are Linear's own sample tickets.
- The project document "Planning notes, 29–30 October 2026" holds the last planning chat; its copy is docs/planning-notes-2026-10-30.md.

## Code

Next.js 16 (App Router) and TypeScript, with Postgres through Drizzle. `npm run dev` runs it with an embedded Postgres (PGlite) in `.data/`. With `DATABASE_URL` set it uses that database instead; run `npm run db:migrate` after each schema change. Next.js 16 changed a lot, so read its docs in `node_modules/next/dist/docs/` before using a Next.js API.

- `src/app/[slug]/route.ts` serves creators' links, and `perk-page.ts` beside it is the page they show first when a hotel turned that on. `src/app/webhooks/[system]/route.ts` takes in booking systems' updates, and `src/app/admin/connect/[system]/route.ts` is where a hotel comes back after approving Creator Links. `src/app/admin/` is the admin, and its forms post to `actions.ts`. `src/proxy.ts` checks the admin password.
- `src/server/` holds the queries, one file per subject. Each function takes the database as its first argument, so tests pass an in-memory one. `src/lib/` holds helpers with no database.
- Everything specific to one booking system goes in its own file in `src/lib/booking-systems/`, behind the `Connector` in `connector.ts`. `src/server/connections.ts` does the rest, the same for every booking system. Creator Links connects to Vayada, Lodgify, Guesty and Hostaway so far; `other.ts` covers every other booking system, with codes and bookings by hand. Keep the general part free of any one system: Flamur asked for that on 2026-10-31, so Mews and the others can plug in the same way.
- A hotel connects in one of two ways. An `ApprovalConnector` (Vayada) sends it to the booking system's approval page. A `KeyConnector` (CRE-24) shows a "paste the key" form with one or more fields; the booking system then sends updates to the hotel's own address, `/webhooks/<system>/<hotel id>`, and `readEvent` gets that hotel's session to check them. A connector without `createCode` and `retireCode` leaves the codes to the hotel, made by hand, while bookings still come in by themselves.
- `src/lib/email-copies/` reads booking emails that hotels copy to us (CRE-10): the mailbox (Postmark) and the AI reader (Claude) each sit behind a small interface, and `src/server/email-copies.ts` turns what the AI read into bookings. `npm run fetch-emails` fetches new emails; it needs DATABASE_URL. See [docs/booking-email-copies.md](docs/booking-email-copies.md).
- `src/lib/booking-system-finder/` finds a hotel's booking system from its website (CRE-9); the admin page `/admin/finder` shows what it finds. What each system's booking page looks like is in its `systems.ts`, with sources in docs/research/booking-system-finder.md. Its tests use the made-up hotel websites in `src/dev/pretend-hotel-websites.ts`.
- `src/lib/hotel-facts/` writes each hotel's fact sheet (CRE-22), for the Instagram bot to answer followers from: it reads the home page and up to five pages of the hotel's own website, picked by their words in six languages, with the finder's careful fetching (now shared in `src/lib/careful-web.ts`), and Claude turns them into short facts by topic, each with its page, behind a reader interface with a pretend version (`src/dev/fake-fact-reader.ts`). `fact-sheet.ts` is the contract the bot relies on. `src/server/hotel-facts.ts` stores it: a re-read replaces the AI's facts but never one fixed by hand, added, changed or removed by the hotel or the admin (both count as `fixedByHotel`). A read runs after the response (`after()`), when the website is saved in setup or the admin, by a "read again" button, and from `npm run daily` once a sheet is 30 days old. The hotel fixes its sheet on `/hotel/facts`, an optional page that isn't a setup step, and the admin on the hotel's admin page.
- `src/app/hotel/` holds the hotel's own pages (CRE-9, part 2): a hotel the admin invited signs in with no password, by a link or a 6-digit code sent to its email (`src/server/hotel-sign-in.ts`), and stays signed in on that device for 30 days. Then it sets itself up in four steps: its website and booking system (the finder), only the steps for that system (`src/server/hotel-setup.ts`), the monthly check email, and the perk page. Its forms post to route handlers, never to server actions, and each one acts only on the signed-in hotel.
- `src/server/billing.ts` bills a month: one invoice per hotel and one payout per creator, fixed when made. The rules behind it (approval 14 days after check-out, the amounts) are in `src/lib/commission.ts`.
- `src/server/monthly-checks.ts` is the hotel's monthly check (CRE-23): the list on the 1st, the hotel's marks through its link (`src/app/check/`), and the bill on the 8th. `npm run daily` does what's due each day; it needs DATABASE_URL and PUBLIC_BASE_URL. Emails go through the `Mailer` in `src/server/email.ts`. For now they wait in the admin's Outbox and nothing really goes out.
- `src/dev/` holds the pretend Vayada, Lodgify, Guesty, Hostaway, Postmark and AI that the tests use; `npm run fake-vayada` and `npm run fake-lodgify` run the pretend Vayada and Lodgify on a laptop. `npm run catch-up` fetches missed booking updates for every connected hotel; it needs DATABASE_URL.
- To change the schema, edit `src/db/schema.ts`, run `npm run db:generate`, and commit the new file in `drizzle/`.
- `npm test` runs the tests.
- The code is on GitHub, in the private repo [FlamurMaliqi/creator-links](https://github.com/FlamurMaliqi/creator-links).

## Rules

- Vayada: on 2026-10-30 Flamur decided Creator Links is a standalone tool that does all of the work, and Vayada is just its first connection partner, like Mews later. Nothing about creators goes into Vayada. The recommended connection is in docs/vayada-connection-plan.md, not approved yet. Ask before using Vayada code, data or accounts, and keep this project's Linear work in this workspace.
- The guest always books on the hotel's own website. Don't bring back our own booking page or an extra sales channel; that was rejected. (On 2026-10-30 Flamur asked whether we could offer both; that's still open.)
- Hotel setup stays at about 10 minutes, once, without switching PMS, channel manager or booking engine.
- Never log in to a hotel's system with staff passwords or automate it: it breaks the vendors' terms.
- API keys go into the macOS Keychain with `~/toolbox/secrets/set-key NAME`, never into files or chat.
- The research pages are Superset pages with their source in docs/research/. Republish one with `superset pages publish <file> --page <id>`; the ids are in docs/strategy.md.

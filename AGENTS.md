# Creator Links (working name)

Affiliate links and codes so creators earn commission on hotel bookings made directly on the hotel's own website. Read [docs/strategy.md](docs/strategy.md) first: it holds every decision made so far. Then read [docs/planning-notes-2026-10-30.md](docs/planning-notes-2026-10-30.md): where the last planning chat stopped.

## Working with Flamur

- Answer in short, plain English: 2–4 sentences, then one yes/no question in everyday words.
- Flamur often replies "explain simpler". Use one idea per sentence, no jargon, and at most four one-line steps.
- Explaining a plan is not a go. Build only after an explicit yes.
- Documents for other people go on Superset pages (`superset pages publish`), not Claude artifacts.
- When a decision changes, update docs/strategy.md and the Linear project overview.

## Linear

Workspace "Creator Links" (linear.app/creator-links), team key `CRE`, MCP server `linear_creatorlinks`. Never file this project's work in the Vayada workspace.

- The project "First hotels" holds the plan (its overview is the text of docs/strategy.md) and the tasks CRE-5 to CRE-17.
- CRE-5, the perk page, is the first build and waits for Flamur's go. CRE-6, CRE-7, CRE-8 and CRE-17 are Flamur's own decisions and tasks.
- CRE-1 to CRE-4 are Linear's own sample tickets.
- The project document "Planning notes, 29–30 October 2026" holds the last planning chat; its copy is docs/planning-notes-2026-10-30.md.

## Rules

- Vayada: on 2026-10-30 Flamur said it doesn't make sense to keep this separate from Vayada right now. What that covers isn't decided yet. Until it is, ask before using Vayada code, data or accounts, and keep this project's Linear work in this workspace.
- The guest always books on the hotel's own website. Don't bring back our own booking page or an extra sales channel; that was rejected. (On 2026-10-30 Flamur asked whether we could offer both; that's still open.)
- Hotel setup stays at about 10 minutes, once, without switching PMS, channel manager or booking engine.
- Never log in to a hotel's system with staff passwords or automate it: it breaks the vendors' terms.
- API keys go into the macOS Keychain with `~/toolbox/secrets/set-key NAME`, never into files or chat.
- The research pages are Superset pages with their source in docs/research/. Republish one with `superset pages publish <file> --page <id>`; the ids are in docs/strategy.md.

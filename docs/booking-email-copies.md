# Booking email copies (CRE-10)

Built on 2026-11-19, after Flamur's go. Hotels on booking systems Creator Links can't connect to (the "Other booking system" choice) copy their booking emails to an address of ours. Creator Links reads each email with AI and records the bookings that used one of the hotel's creator codes. It works today with made-up emails and pretend services; it needs a Postmark account, an Anthropic API key and real sample emails before a real hotel uses it.

## How a hotel sets it up

1. On the hotel's page in the admin, click **Turn on email copies**. The hotel gets its own address, like `1a2b3c+k3x9mpq7wz2a@inbound.postmarkapp.com`.
2. The hotel adds that address where its booking system copies booking emails to. On SiteMinder the field is "Reservation confirmation CC e-mail".
3. A test booking with a creator's code shows up on the hotel's page.

A hotel can also do this itself on its own setup pages (CRE-9): when it says its booking system is one of the systems below, copies turn on and the page shows its address, where it goes in that system, and when the first email arrived. Where each system takes the address is in `copyTo` in `src/lib/booking-system-finder/systems.ts`.

Systems that can copy booking emails, from the CRE-10 comment: SiteMinder, Little Hotelier, Guestline, STAAH, RMS, HotelRunner, Cloudbeds and Beds24.

## How it works

- **Two ways in.** Once the site is online, Postmark posts each email to `/webhooks/email`. Before that, and to catch anything the webhook missed, `npm run fetch-emails` (or the hotel page's **Fetch new emails** button on a laptop) fetches the emails that came in since the last fetch. An email that arrives both ways counts once.
- **Kept as received.** Each email is stored with its sender, recipients, subject, date line, text and HTML. The admin shows it, what the AI read, and what came of it.
- **The AI reads it.** Claude Haiku 5.5 (`claude-haiku-5-5`, the cheapest current Claude model) reads the booking reference, check-in, check-out, room price, extras, currency, the code, and whether it's a new booking, a change, a cancellation or not a booking. Structured output makes it answer in a fixed shape. One email costs a small fraction of a cent.
- **Only creator bookings count.** A booking counts only with one of the hotel's codes, retired ones too. Others are listed as ignored.
- **Same booking logic.** New bookings go through the same function as bookings typed in by hand, marked "Email copy". A change updates the booking with the same reference; a cancellation marks it cancelled, also when it was typed in by hand.
- **Check by hand.** When the AI isn't sure, or the reference or code it read isn't actually in the email, the email goes on the hotel page's "Check by hand" list instead of being booked.
- **When the AI is down,** the email stays unread and the next fetch reads it again.

The email service and the AI each sit behind a small interface (`Mailbox` and `BookingEmailReader` in `src/lib/email-copies/`), so either can change later. Tests use a pretend Postmark and a pretend AI in `src/dev/`. `npm run try-email-reader` has the real AI read the made-up samples and shows where it differs.

## Choosing the email service

Needed: a working address without a domain of our own (the name is undecided), a way to tell hotels apart on one address, and an API to fetch emails before the site is online.

| | Address without our domain | Tells hotels apart | Fetch emails by API |
|---|---|---|---|
| **Postmark** (chosen) | Yes: `hash@inbound.postmarkapp.com` per server | Yes: `hash+TOKEN@…`, as `MailboxHash` | Yes: inbound search and details |
| CloudMailin | Yes: `…@cloudmailin.net` | Not confirmed | Lists "incoming statuses", and its API has to be switched on by asking them |
| Mailgun | Only its test domain, limited to one route | With routes, on our own domain | Stored emails by a storage URL found in the event logs |

Postmark's inbound email needs its Pro plan, from $16.50 a month for 10,000 emails; the free plan doesn't include it. Moving to our own domain later only needs an MX record pointing at Postmark.

Postmark can't sign its webhooks. It recommends a user name and password in the webhook address, which `/webhooks/email` checks (`POSTMARK_WEBHOOK_PASSWORD`), plus allowing only Postmark's IP addresses if the host can.

## Sources

Read on 2026-11-19, only the vendors' own pages.

- Postmark, configure an inbound server: every server has an inbound address `yourhash@inbound.postmarkapp.com`; the webhook address can hold a user name and password. https://postmarkapp.com/developer/user-guide/inbound/configure-an-inbound-server
- Postmark, inbound webhook: the JSON fields; mail to `user+12345@…` gives `MailboxHash` 12345; anything but a 200 is retried up to 10 times, a 403 stops the retries; after that the email shows as an inbound error. https://postmarkapp.com/developer/webhooks/inbound-webhook
- Postmark, messages API: `GET /messages/inbound` (count up to 500, count plus offset up to 10,000, only "processed" emails unless a status is given, dates in US Eastern Time) and `GET /messages/inbound/{id}/details`, with the `X-Postmark-Server-Token` header; emails are kept 45 days by default, 7 to 365 days by setting. https://postmarkapp.com/developer/api/messages-api
- Postmark, webhooks overview: no signatures; basic auth and IP allowlisting recommended. https://postmarkapp.com/developer/webhooks/webhooks-overview
- Postmark, inbound domain forwarding (our own domain later). https://postmarkapp.com/developer/user-guide/inbound/inbound-domain-forwarding
- Postmark, pricing. https://postmarkapp.com/pricing
- CloudMailin, from its documentation and API reference as shown in search results (its docs refused automated reading): https://docs.cloudmailin.com/features/using_the_cloudmailin_email_api/ and https://api.cloudmailin.com/api
- Mailgun, the test domain receives through one route only: https://documentation.mailgun.com/docs/mailgun/faq/faqs ; stored emails: https://documentation.mailgun.com/docs/mailgun/user-manual/receive-forward-store/
- Claude model and structured output: Anthropic's Claude API reference (models list, structured outputs), as of 2026-11-19.

## To check with real emails

- That Postmark puts our token in `MailboxHash` or `OriginalRecipient` when we're only copied in. The code also looks for our address in To, Cc and Bcc.
- Whether each system's emails show the code, split the room price from extras, and are sent for changes and cancellations.
- The room price leaves out a city or tourist tax shown on its own line. Whether VAT belongs in it is for Flamur to say.
- PDF attachments aren't read. If a system puts the booking only in a PDF, that needs adding.
- US-style dates like 12/10/2026 are read the way the rest of the email writes dates; when that's unclear, the email goes to "Check by hand".

## Open decisions

- **How long to keep the emails.** They hold guests' names, email addresses, stays and prices. Nothing deletes them yet. Postmark keeps its own copy 45 days by default (7 to 365). Flamur decides, with the GDPR contract each hotel signs in mind.
- **Fake emails.** Anyone who learns a hotel's address could send a made-up booking with a creator's code. The address has 12 random characters, the code must be the hotel's, and the hotel's monthly check (CRE-23) shows every creator booking. Accepting only the booking system's sender address would close it further.

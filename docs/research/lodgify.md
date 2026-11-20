# Lodgify: what its API allows

Checked on 2026-11-19 for CRE-24, from Lodgify's own pages only. The sources are at the end; the numbers in brackets point to them.

## Short answer

- **It works.** Lodgify's booking webhooks say which promotion code the guest used (`booking.promotion_code`) [5].
- **Codes are made by hand.** The API has no calls for promotions or codes [2]. The hotel makes each creator's code in Lodgify itself, the way "Other booking system" works. Bookings still come in by themselves.
- **Missed bookings:** Creator Links can fetch the bookings changed since a time [6], but those answers don't include the code [6][7]. So catching up can update bookings Creator Links already knows (a cancellation, new dates), but it can't find a new creator booking whose webhook got lost. Lodgify retries a failed webhook up to 10 times [4], so that should be rare.

## The API key

- **Where the owner finds it:** Settings → Public API, then the copy icon [8]. The page is https://app.lodgify.com/#/reservation/settings/publicApiToken [8].
- **One key per account.** The owner can't make a new one; Lodgify support replaces it if it leaked, and the old one stops working at once [8].
- **What it can do:** it reads and writes everything the API offers [1]. It goes in the `X-ApiKey` header [3]. The API is at https://api.lodgify.com [3].
- **Plans:** "API endpoint" is in Starter, Professional and Ultimate, not in Basic [9]. "Promotions support" is in the same three plans [9]. Basic is for one property [9].
- **Limits:** 600 calls a minute on v1 and 750 on v2 [10].
- **Partner registration:** Lodgify allows only a limited number of API keys for an integration from an unregistered software company, and asks such companies to register through https://www.lodgify.com/partners/ [10]. Creator Links will need this before many hotels connect.

## Which code the guest used, and the price

- **The webhook has the code.** Every booking event sends the same booking object, with `booking.promotion_code`: "Promotion code used in the booking" [5].
- **The webhook's price** is in `current_order`: `amount_gross` with `amount`, `total_room_rate_amount`, `total_fees_amount`, `total_taxes_amount` and `total_promotions_amount`, the same split in `amount_net` and `amount_vat`, and `booking_total_amount` [5]. Amounts are text, like `"1235"` [5]. Add-ons are listed in `booking.add_ons` with name and units, but without a price [5].
- **Fetching a booking** (`GET /v2/reservations/bookings/{id}`) gives `total_amount` and `subtotals` with `stay`, `promotions`, `fees`, `taxes`, `addons` and `vat`, plus `status`, `canceled_at`, `is_deleted`, `updated_at` and `currency_code` [6][7]. It has no promotion code [6][7]. The v1 booking and its quote have none either [11][12].
- **Statuses:** `Open`, `Tentative`, `Booked` and `Declined` [6]. Creator Links counts only `Booked` as a booking; anything else, or a booking with `canceled_at` set or moved to the trash, counts as cancelled. There's no no-show status, so the hotel's monthly check (CRE-23) covers no-shows.
- **To check with a real booking:** which subtotal the extras land in, and whether `promotions` is a positive or negative number. The docs don't show the shape of amounts in v2 [6].

## Making and retiring codes

- **Not possible through the API.** Lodgify's API reference lists properties, rates, availability, reservations, quotes, messages and webhooks, and nothing about promotions or discounts [2].
- **By hand:** Rentals → the rental → Pricing → + Add → Create new promotion, with a promotion code [13]. The newer "Discounts (beta)" screen has a "Promo code" type too [14].
- **Rules for codes:** a code can be used any number of times, is at most 15 characters, and is case-sensitive [13]. Creator Links' codes are capital letters and numbers, so the hotel types them in exactly as shown, and codes longer than 15 characters won't work in Lodgify.
- Codes only work on the owner's Lodgify website, not on Airbnb or other channels [13].

## Hearing about bookings

- **Webhooks:** `POST /webhooks/v1/subscribe` with `target_url` and `event` [15]. The answer has an `id` (needed to unsubscribe) and a `secret` (needed to check signatures), and the secret is only given once [15]. `GET /webhooks/v1/list` lists them and `DELETE /webhooks/v1/unsubscribe` with the `id` removes one [16][17].
- **Each `target_url` must be unique,** otherwise Lodgify answers 409 [15]. So each event needs its own address.
- **Booking events:** `booking_new_any_status`, `booking_new_status_booked`, `booking_change`, `booking_status_change_booked`, `booking_status_change_tentative`, `booking_status_change_open` and `booking_status_change_declined` [15].
- **Checking a webhook:** the `ms-signature` header holds `sha256=SIGNATURE`, an HMAC-SHA256 of the raw body with the webhook's secret, in capital letters [4]. There's no timestamp, so a copied message can't be told apart by age.
- **Retries:** anything but `200 OK` is retried, up to 10 times in total [4].
- **No event id and no version:** a webhook doesn't say which change it is or when it happened [5]. Creator Links therefore fetches the booking each time a webhook arrives, and uses its `updated_at` to put changes in order [7].
- **Fetching changes since a time:** `GET /v2/reservations/bookings?updatedSince=<time>`, 50 a page by default, with `page` and `size` [6]. v1 has `modifiedSince` [12].

## A link that fills in the code

Lodgify's own help says how: open the website's checkout page for the rental and add `promotion=<code>` to the address, like https://checkout.lodgify.com/railey-beach/123456/reservation?promotion=affiliatecode1 [18]. The address is `https://checkout.lodgify.com/<website name>/<rental id>/reservation`, and it is one per rental [18]. The website name is under Domains and the rental id under Rentals [18]. So for a hotel with this kind of booking page address, the creator's link fills in the code by itself. On any other address, the guest types the code at checkout [13].

Lodgify's article uses this for a partner program with promotions that give no discount, and notes that discounts with codes can't be used "at the same time" for that setup [18]. Whether the link also fills in a real discount code needs a test on a trial account.

## Trial and test accounts

- **Free trial:** 7 days, no credit card, longer on request [19].
- **No sandbox** or developer account is mentioned in the API docs [3].
- To test for real, someone signs up for the trial, adds a rental and a promotion code, and copies the API key. The trial has to be on a plan with the API, so the trial needs Starter or higher [9].

## Sources

1. Lodgify API docs, Authorization: https://docs.lodgify.com/docs/authorization (quoted in search results; the page itself blocks automated reading)
2. Lodgify API docs index: https://docs.lodgify.com/llms.txt
3. Lodgify API docs, the OpenAPI definitions on each reference page (server `https://api.lodgify.com`, `X-ApiKey` header): https://docs.lodgify.com/reference/webhooksapi_subscribe_post
4. Lodgify API docs, Webhooks: https://docs.lodgify.com/reference/webhooks
5. Lodgify API docs, Webhook objects: https://docs.lodgify.com/reference/webhook-objects
6. Lodgify API docs, v2 List of bookings: https://docs.lodgify.com/reference/getallasync
7. Lodgify API docs, v2 Booking by id: https://docs.lodgify.com/reference/getasync
8. Lodgify Help Center, Find your API key: https://help.lodgify.com/hc/en-us/articles/360010182700-Find-your-API-key
9. Lodgify pricing, Compare plans: https://www.lodgify.com/pricing/
10. Lodgify API docs, Rate Limits: https://docs.lodgify.com/docs/rate-limits
11. Lodgify API docs, v1 booking details: https://docs.lodgify.com/reference/getbookingbyid-1
12. Lodgify API docs, v1 bookings list and quote: https://docs.lodgify.com/reference/bookingslist-1 and https://docs.lodgify.com/reference/getquotebybookingid-1
13. Lodgify Help Center, Configure promotions: https://help.lodgify.com/hc/en-us/articles/360002853394-Configure-promotions
14. Lodgify Help Center, Configure discounts (BETA): https://help.lodgify.com/hc/en-us/articles/24650692701084-Configure-discounts-BETA
15. Lodgify API docs, Subscribes to a webhook: https://docs.lodgify.com/reference/webhooksapi_subscribe_post
16. Lodgify API docs, User's webhooks: https://docs.lodgify.com/reference/webhooksapi_list_get
17. Lodgify API docs, Unsubscribes from a webhook: https://docs.lodgify.com/reference/webhooksapi_unsubscribe_delete
18. Lodgify Help Center, Create an affiliate program: https://help.lodgify.com/hc/en-us/articles/360008062254-Create-an-affiliate-program
19. Lodgify pricing page FAQ ("free 7-day trial, extendable on request, with no credit card required"): https://www.lodgify.com/pricing/

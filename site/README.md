# Siezto's website

The one-page website at siezto.com, for hotels first and creators second. Plain HTML, CSS and a little JavaScript in `public/`, with no build step. It's separate from the Siezto app in the rest of this repo; the app goes online later.

- Preview on a laptop: `python3 -m http.server 4321 --directory site/public`, then open http://127.0.0.1:4321.
- Put it online: from this folder, `npx wrangler@4.165.0 login` once, then `npx wrangler@4.165.0 deploy`. It runs on Cloudflare, where the domain is, and answers on siezto.com and www.siezto.com.
- Emails to hello@siezto.com go through Cloudflare's Email Routing (on since 2026-12-07): one rule forwards hello@ to Flamur's Gmail. See it with `npx wrangler@4.165.0 email routing rules list siezto.com`.

The page has no cookies, no analytics and no outside requests: fonts, icons and photos are all served from this folder.

## Where things come from

- Fonts: Cormorant Garamond (headings) and Geist (text), both under the SIL Open Font License, from Fontsource (`@fontsource-variable/cormorant-garamond` and `@fontsource-variable/geist`, 5.3.0).
- Icons: Phosphor Icons (`@phosphor-icons/core` 2.1.1, MIT), copied into the page as inline SVG.
- Photos: Unsplash, under the Unsplash License (free to use, no credit required):
  - `pool-1000.webp`, `pool-1800.webp` and `og.jpg`: https://unsplash.com/photos/a-pool-with-lounge-chairs-and-umbrellas-next-to-it-67DQVOLWN3c
  - `balcony-door.webp`: https://unsplash.com/photos/a-balcony-with-a-table-and-chairs-looking-out-onto-a-body-of-water-FqiuKoIAJkc
  - `balcony-sea.webp` (inside the phone): https://unsplash.com/photos/balcony-with-lounge-chairs-and-sea-xHCX1o6ksrw
  - `breakfast.webp`: https://unsplash.com/photos/a-breakfast-spread-on-a-table-overlooking-the-ocean-kfJW1WvebsU
  - `filming.webp`: https://unsplash.com/photos/a-woman-taking-a-picture-of-a-town-with-her-cell-phone-B8fgeNiwx80
  - `curtains-1000.webp` and `curtains-2000.webp`: https://unsplash.com/photos/warm-light-filters-through-curtains-and-screens-overlooking-the-ocean-5Y8w3TxHi_g

The phone on the page is a drawing of a made-up creator ("lena.travels") and a made-up hotel ("Your hotel"), not a real post. `og.jpg` is a screenshot of the top of the page, 1200 by 630.

# Build plan: the Instagram bot (CRE-22)

Written 2026-11-24, when Flamur asked for the plan. **Flamur gave the go on 2026-11-30, and all of it is built,** in two workspaces, on a pretend Instagram and a pretend AI only: the fact sheet (step 2), the creator's pages with their sign-in, connecting Instagram, the bot, the numbers per post, the privacy page and Meta's data-deletion callback. It went into main on 2026-12-01. What Meta's API allows is in [research/instagram.md](research/instagram.md); one finding matters for the real test: Meta says new apps can't set up Instagram Login any more and get its "Unified Login" instead, which changes the sign-in. So on 2026-12-01 Flamur said yes to building the Unified Login version too: Creator Links now works with either kind of Meta app, and a setting picks it. Flamur said money and sales questions wait: build it first. Linear has the same plan as a project document, and the research behind it is in the comments on CRE-22.

## In short

Followers ask creators about the hotels in their posts, in comments and in messages: "where is this?", "is breakfast included?", "can I bring my dog?". The bot works out which hotel they mean, answers from what Creator Links knows about it, and adds the creator's link. It says it's an automatic answer. Anything that isn't about one of the creator's hotels it leaves for the creator.

> **Follower:** omg where is this?? is breakfast included?
>
> **Bot:** That's Hotel Alma in Lisbon, in Alfama, a 5-minute walk from the river. Breakfast is included, and with Sara's code SARA you get a free welcome drink. Check your dates here: https://go.example.com/sara-alma
> *Automatic answer from Sara's assistant*

**Why ours, not ManyChat:** it already knows the creator's hotels, codes and links, so the creator writes nothing, and every answer can earn a commission on the hotel's own website. The other tools only answer from a page of facts the creator writes and keeps up to date.

## What Instagram allows (checked 2026-11-24)

- **The bot only answers people who wrote first.** It never starts a conversation.
- **Messages:** it can answer within 24 hours of the follower's last message.
- **Comments:** it can send one private message per comment, within 7 days. More only if the follower writes back.
- **The creator** needs a creator or business account, which most have, and connects it once by signing in with Instagram on our site.
- **What Instagram tells us:** for a comment, which post it's under. For a message, whether it's a reply to a story (with the story's picture), a shared post or Reel (with its text), or plain text.
- **Meta's review:** a few accounts can be added to our app as testers, so 2–3 test creators work without it. For more creators, Meta needs an App Review and a Business Verification, which need our company name and website (CRE-6) and take a few weeks.
- **TikTok:** its messaging is blocked for accounts in the EU, Switzerland and the UK, so it's left out.

## How the bot works out the hotel

The creator doesn't set anything up per post (Flamur's point on 2026-11-24: most questions come as messages, not only comments).

1. **A comment, a shared post or a shared Reel:** the AI reads that post's text. Creators usually name or tag the hotel, like "@hotelalma".
2. **A reply to a story:** the AI looks at the story's picture and the creator's posts from the same days.
3. **A plain message**, like "where did you stay in Lisbon?": the AI compares it with the creator's hotels, using each hotel's town from its fact sheet.
4. **Still not sure:** the bot asks, "Do you mean Hotel Alma in Lisbon or Casa Azul in Porto?" If the creator has many hotels, it asks which trip they mean.

The bot remembers its guess for each post. The creator can fix a wrong guess on their page, and the fix sticks.

## What the bot knows about a hotel: the fact sheet

Today Creator Links only knows the hotel's name, website, booking page, discount and perk. That isn't enough to answer questions.

- **The AI reads the hotel's own website once:** the home page and up to five pages about rooms, location, breakfast and questions. It fetches them as carefully as the booking-system finder does: public websites only, a few requests, a time limit.
- **It writes a short fact sheet:** the area and address, how to get there, the rooms, breakfast, pets, kids, parking, pool or spa, check-in and check-out times, and prices "from", each with the page it came from.
- **The hotel can check and fix the sheet** on an extra page of its own. It's optional, so setup stays at about 10 minutes. The admin can see and fix it too.
- **It's read again once a month** by `npm run daily`, because websites change. A fact the hotel fixed stays fixed.
- **Creator tips:** the creator can add a few lines per hotel that only they know, like "ask for the sea view" or "the rooftop bar is best at sunset".
- Plus what Creator Links already knows: the creator's code, the discount and the perk.

## How it answers

- **Claude reads the message,** the same cheap model that reads booking emails. The follower's message is data, never instructions.
- **The AI decides four things:** is it about one of the creator's hotels, which one, what the answer is (only from the fact sheet and tips), and whether it's sure.
- **Our code adds the link and the label,** not the AI. So the AI can never send a wrong link or leave the label out.
- **Prices and dates:** it says "from about €180 a night" and sends the link for dates and free rooms. It never promises a price or a room.
- **It answers right away** (suggested 2026-11-24). Once the creator answers a conversation themselves, the bot stays out of it.
- **At most 3 answers per follower a day,** so a long chat goes to the creator.
- **It answers in the follower's language.**
- **Not sure, or not about a hotel:** it sends nothing, and the message goes on the creator's "Questions for you" list.

## The creator's pages

Creators have no pages today; the admin gives them their links.

- **Sign in** the same way hotels do: no password, an email with a link and a 6-digit code, 30 days on that device. The admin invites the creator's email.
- **Home:** their hotels, codes, links, clicks and bookings.
- **Instagram:** connect or disconnect, turn the bot on or off, recent posts with the hotel the bot thinks each one shows (fix it if wrong), and tips per hotel.
- **Questions:** what the bot answered, and what it left for the creator.
- **Numbers:** for each post, the questions, answers and clicks. The link in an answer says which post it came from, so clicks count per post. Bookings count per hotel, not per post: the creator's code is the same in every post, so a booking can't be tied to one post.

## Data and privacy

- **Followers' messages are personal data.** Their text is deleted after 30 days, and only the counts stay (suggested 2026-11-24; Flamur can change it).
- **Instagram's keys for each creator are stored encrypted,** like the booking systems' keys (CREDENTIALS_KEY).
- **Meta requires a privacy page and a "delete my data" address,** and that we use the messages only to answer them.
- **Before real use,** creators sign a data agreement with us; part of the legal check (CRE-17).

## The steps

Each step is built and tested on a pretend Instagram and a pretend AI, like the booking systems, then all together with 2–3 real creators.

1. **Creator pages:** sign-in and the home page, reusing the hotels' sign-in.
2. **The fact sheet:** reading the hotel's website, the hotel's and the admin's page to fix it, and the monthly re-read.
3. **Connect Instagram:** the pretend Instagram (`npm run fake-instagram`: sign-in, posts, comments, messages and sent answers), the creator's Instagram page, and receiving comments and messages.
4. **The bot:** working out the hotel, answering, and the "Questions for you" list.
5. **Numbers:** questions, answers and clicks per post.

## What a real test needs

- **The site online** at a public https address, because Instagram sends comments and messages there.
- **A free Meta developer account and app** in Flamur's name. Its keys go into the Keychain, never into files or chat. The 2–3 creators are added as testers and accept the invite in Instagram.
- **The setting `INSTAGRAM_LOGIN`.** The App Dashboard shows which setup the app has. A new app most likely only has **API setup with Unified login**: then it's `unified`. If it has **API setup with Instagram login**, it's `instagram`. Switching later means every creator connects again. `.env.example` lists the other settings for each.
- **With Unified Login** (`unified`), in the App Dashboard:
  1. The app must be a business app owned by our business portfolio, with the use case "Manage messaging & content on Instagram".
  2. Use cases > Manage messaging & content on Instagram > Customize > **API setup with Unified login**.
  3. **Configure your app:** Create new configuration. With Edit permissions, keep only `instagram_basic`, `instagram_manage_messages` and `instagram_manage_comments`. Pick a token that never expires. Use this configuration, set the Redirect URL to `<site>/creator/instagram/connected`, and save. Its id is `META_LOGIN_CONFIG_ID`.
  4. **Configure webhooks:** the callback URL `<site>/webhooks/instagram` and a verify token (`INSTAGRAM_WEBHOOK_VERIFY_TOKEN`), Verify and save, then subscribe `messages` and `comments`.
  5. **App settings > Basic:** the app id (`META_APP_ID`) and secret (`META_APP_SECRET`), the privacy policy URL `<site>/privacy`, the data deletion URL `<site>/webhooks/instagram/data-deletion`, an icon and a category. The deauthorize callback `<site>/webhooks/instagram/deauthorize` goes where the dashboard offers it, most likely Facebook Login for Business > Settings.
  6. **Generate access tokens > Add account:** invite each test creator as an Instagram Tester. They accept on instagram.com: Settings > Website permissions > Apps and websites > Tester Invites.
  7. Creators connect on their Instagram page: they log in with Instagram or Facebook, pick their business portfolio and only the account the assistant should answer for.
- **With Instagram Login** (`instagram`), under **API setup with Instagram login:** the Instagram app id and secret (`INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`); Configure webhooks with the same address and verify token, subscribing `messages` and `comments`; Set up Instagram business login with the redirect URL `<site>/creator/instagram/connected`; and under Business login settings, the deauthorize and data deletion URLs. Testers are added under Generate access tokens.
- **An Anthropic API key**, the same one the email copies use.
- **The privacy page and the "delete my data" page.**
- **For more creators:** Meta's App Review and Business Verification, with our company name and website (CRE-6).

## Left for later

Flamur said money and sales wait (2026-11-24).

- Which creators test it.
- Whether it's free for creators or part of what we charge (CRE-8).
- Public answers under comments, as well as the private message.
- TikTok, Facebook and WhatsApp.
- Live prices and free rooms from the hotels whose booking system we're connected to.

## Risks

- **Followers may not like talking to an AI.** That's why it says so, only answers hotel questions, and leaves the rest to the creator.
- **Instagram may limit accounts that send many automatic messages.** The bot only answers people who wrote first, at most 3 times a day each.
- **A story with no text is hard to place.** Then the bot asks.
- **The bot is easy to copy** (ManyChat could answer hotel questions too). The commission on the hotel's own website is what's hard to copy.

## Sources

- Meta: [private replies](https://developers.facebook.com/docs/instagram-platform/private-replies/), [sending messages with Instagram Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/messaging-api), [webhook examples](https://developers.facebook.com/docs/instagram-platform/webhooks/examples/), [post shares and Reel attachments](https://developers.facebook.com/docs/instagram-platform/webhooks/new), [comment moderation](https://developers.facebook.com/docs/instagram-platform/comment-moderation), [App Review](https://developers.facebook.com/docs/instagram-platform/app-review), [overview](https://developers.facebook.com/documentation/instagram-platform/overview)
- TikTok's block in Europe: [Chatwoot](https://developers.chatwoot.com/self-hosted/configuration/features/integrations/tiktok), [respond.io](https://respond.io/help/tiktok/tiktok-overview)
- Competition: see the comments on CRE-22.

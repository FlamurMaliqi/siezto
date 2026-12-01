# Instagram: what its API allows

Checked on 2026-11-30 for CRE-22, from Meta's own pages only, and the Unified Login part again on 2026-12-01. The sources are at the end; the numbers in brackets point to them.

## Short answer

- **A new Meta app can't use Instagram Login any more.** Meta's migration guide says: "Newly created apps can't set up the Instagram API with Instagram Login" [10]. Meta now recommends the "Instagram API with Unified Login" for new integrations, and new features ship only there [1][11]. Apps that already use Instagram Login keep working, with no end date [10]. The bot plan counts on a new app [55], so it will most likely need Unified Login. The section "Unified Login, for a new app" below lists what changes.
- **Sign-in with Instagram Login** goes through three steps. The person approves at `www.instagram.com`. Creator Links swaps the code at `api.instagram.com`, then swaps the short token for a 60-day one at `graph.instagram.com`, and refreshes it before day 60 [3].
- **The bot can answer** a message within 24 hours of the follower's last message [23][25]. It can answer a comment with one private message within 7 days. It can send more only after the follower writes back, and then within 24 hours [24]. A message can be at most 1000 bytes of text [23].
- **What the webhooks say:** a story reply includes the story's URL and id [15]. A shared post has type `ig_post`, with the post's id, caption and URL [16]. A shared Reel has type `ig_reel`, with URL, caption and video id [19]. A comment includes the post's id and the commenter's id and username [15].
- **Testing:** apps start with Standard Access, which only works for people who have a role on the app [41]. Serving other creators needs Advanced Access, App Review and Business Verification [1][40]. Webhooks only arrive when the app is published ("Live") [13][18], and publishing needs a verified business [36]. So the plan's "2–3 test creators without review" [55] may not get any webhooks before Business Verification. This needs checking first.
- **The current API version is v27.0**, out since 2026-11-04 [9].

## What Creator Links built, and where it differs from the plan

Built on 2026-11-30 against a pretend Instagram that follows this file (`src/dev/fake-instagram.ts`), with Instagram Login. The Unified Login version followed on 2026-12-01. Everything about Meta's API is in `src/lib/instagram/`: `api.ts` for Instagram Login, `api-unified.ts` for Unified Login, and `graph.ts` for what both share.

- **Both setups.** `INSTAGRAM_LOGIN` picks one: `unified` or `instagram`. Without it, creators can't connect Instagram. The webhooks, the bot, the pages and the database are the same for both. The pretend Instagram plays both, and `npm run dev` uses Unified Login.
- **Unified Login's sign-in** sends the creator to Facebook's dialog with `prompt=login`, so both the Instagram and the Facebook option show. The code swap sends `redirect_uri` too [39]. Then `debug_token` says which permissions were granted and whether the token expires; if Meta won't answer it, the code swap's `expires_in` counts, and without one the token is taken to last.
- **Unified Login's token** isn't renewed: that needs `business_management` [59]. A token that never runs out is never due. One that does gets a note on the creator's page about 30 days before it ends, asking them to disconnect and connect again; `npm run daily` prints it too.
- **Several shared accounts.** The assistant answers for one account. If a creator shares more than one, the connection is refused and they're asked to connect again with only that one. Nothing is subscribed meanwhile.
- **Disconnecting** with Unified Login also unsubscribes the account (`DELETE /<IG_ID>/subscribed_apps`) [10]; if that fails, the creator is disconnected all the same. Instagram Login does as before, since Meta documents the `DELETE` only for Unified Login.
- **A shared post with only its address** (Unified Login [18]) gets the post's id from the address's `asset_id` [16]. If that isn't the post's id, Instagram says the post isn't the creator's, and the bot works without it.
- **A follower's @name with Unified Login** uses `GET /<IGSID>?fields=username`, which isn't documented for this setup [28][60]. If it fails, the creator's list shows no name.
- **Which secret signs.** With Instagram Login, webhooks and Meta's callbacks are checked against the Instagram app secret and, if set, Meta's app secret (`META_APP_SECRET`), since the docs don't say which one signs. With Unified Login, only the Meta app secret.
- **Which id Meta's callbacks name.** Both ids are kept at sign-in, and the deauthorize and data-deletion callbacks match either. With Unified Login, the sign-in's id is the system user's, from `/me`. The deauthorize callback's body isn't documented; it's read like the data-deletion one, with a `signed_request`.
- **Shapes the docs disagree on** are all taken: a body that's an object or an array, comments with or without `changes`, the comment's id as `id` or `comment_id`, times in seconds or milliseconds, and shared posts as `ig_post`, `share`, `ig_reel` or `reel`.
- **Telling the assistant's messages from the creator's.** Every message the account sends comes back as an echo. An echo counts as the assistant's when its id is one the send call answered, or when it carries the "Automatic answer from …" label; any other echo means the creator answered themselves, and the assistant stays out of that chat.
- **Who sent a message.** Messages carry only the follower's id, so the assistant asks for their @name once they've written [28]. Comments carry it already.
- **Captions may lose the @** [30], so the AI also looks for the hotel's name without it. If `caption` doesn't work with Instagram Login at all [30], a comment's post can't be placed by its text; the creator then sets the hotel on their page, and the assistant asks the follower.
- **1000 bytes.** The AI writes at most 600 characters; with the link and the label, anything over Instagram's 1000 bytes isn't sent and goes on the creator's list.
- **Deleted messages.** When a webhook says a follower deleted a message, its text is deleted too [46].
- **The label is in English** ("Automatic answer from Sara's assistant"), as the plan wrote it. The question "Do you mean …?" is in the follower's language for English, German, Portuguese, Spanish, French and Italian, and in English otherwise.
- **A real test needs, besides the Meta app:** webhooks may only arrive once the app is Live, which needs Business Verification [13][36], and in Standard Access the followers who write may need a role on the app too [46][52]. The first test should check both with Flamur's own accounts before inviting creators.

## Unified Login or Instagram Login

- **There are three setups.** Unified Login is for new integrations. Instagram Login is for existing Instagram Login integrations. Facebook Login is for accounts linked to a Facebook Page [1].
- **New apps:** they can't set up Instagram Login [10]. Unified Login needs an app owned by a business portfolio and using Facebook Login for Business. New business-type apps get Facebook Login for Business automatically [12].
- **Existing apps:** Instagram Login "keeps working", and Meta will announce any change in the changelog [10].
- **Neither needs a Facebook Page** [1][11].
- An app can use Facebook Login or Instagram Login, not both [40].
- The rest of this file describes Instagram Login, as asked. The section "Unified Login, for a new app" lists what is different.

## Sign-in (Instagram Login)

**1. The authorize link** [3]:

```
https://www.instagram.com/oauth/authorize
  ?client_id=<INSTAGRAM_APP_ID>
  &redirect_uri=<REDIRECT_URI>
  &response_type=code
  &scope=instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments
  &state=<CSRF_VALUE>
```

- `client_id` is the "Instagram App ID", a numeric string, not the Meta app id [3]. It is in App Dashboard > Instagram > API setup with Instagram login > 3. Set up Instagram business login > Business login settings [3].
- `redirect_uri` must exactly match one of the "OAuth redirect URIs" there. The dashboard may add a trailing slash [3].
- `scope` is a comma-separated list, or a URL-encoded space-separated one [3].
- `state` is optional and comes back on the redirect [3].
- `enable_fb_login` exists: a boolean, `true` by default. `false` hides the "log in with Facebook" option [3]. It was added on 2026-02-06 [17].
- `force_reauth` exists: `true` makes the person type their Instagram password, even if they are already logged in [3].
- The reference page shows the same link on `https://api.instagram.com/oauth/authorize` [4]. The guide uses `www.instagram.com` [3].

**2. The redirect back** [3]:

- On success, the redirect is `https://my.m.redirect.net/?code=abcdefghijklmnopqrstuvwxyz#_`. The `#_` at the end is not part of the code; strip it [3][4].
- The code is valid for 1 hour and can be used once [3].
- On cancel, the redirect has `error=access_denied`, `error_reason=user_denied` and `error_description=The+user+denied+your+request` [3].

**3. Swapping the code for a short-lived token** [3]:

- `POST https://api.instagram.com/oauth/access_token`. Meta's sample sends the fields as a form (`curl -F`) [3].
- The form fields are `client_id`, `client_secret` (the Instagram app secret), `grant_type=authorization_code`, `redirect_uri` (the same one as in step 1) and `code` [3].
- **The docs' answer is wrapped in `data`** [3]:

```json
{
  "data": [
    {
      "access_token": "EAACEdEose0...",
      "user_id": "1020...",
      "permissions": "instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments,instagram_business_content_publish"
    }
  ]
}
```

- `permissions` is one comma-separated string in that example [3]. The same page calls `user_id` both the "Instagram App-scoped User ID" and the "Instagram-scoped user ID" [3]. The token lasts 1 hour [1][7].
- A used or wrong code gets this answer [3]:

```json
{ "error_type": "OAuthException", "code": 400, "error_message": "Matching code was not found or was already used" }
```

**4. Swapping it for a long-lived token** [3][5]:

```
GET https://graph.instagram.com/access_token
  ?grant_type=ig_exchange_token
  &client_secret=<INSTAGRAM_APP_SECRET>
  &access_token=<SHORT_LIVED_TOKEN>
```

```json
{ "access_token": "lZAfb2dhVW...", "token_type": "bearer", "expires_in": 5184000 }
```

- `expires_in` is in seconds, about 60 days. The examples show 5183944 and 5184000 [3][5]. This call must run on the server, because it carries the app secret [3][5]. The path has no version number [3][5].

**5. Refreshing** [3][6]:

```
GET https://graph.instagram.com/refresh_access_token
  ?grant_type=ig_refresh_token
  &access_token=<LONG_LIVED_TOKEN>
```

- The answer has the same three fields [3][6].
- A refresh works only if the token is at least 24 hours old, hasn't expired, and the person granted `instagram_business_basic` [3][6]. The refreshed token is valid for 60 days from the refresh [6]. A token not refreshed within 60 days expires and can't be refreshed [3].
- A token made with "Generate token" in the App Dashboard is already long-lived, for 60 days [7].

**Host and version:**

- After sign-in, every call goes to `graph.instagram.com` [1][23]. `graph.facebook.com` belongs to the Facebook Login and Unified Login setups [1][13].
- The latest version is v27.0, introduced on 2026-11-04. v26.0 came out on 2026-07-29, and v25.0 is available until 2028-07-29 [9]. A call without a version uses the app's default version [30].
- The token goes in an `access_token` query parameter in the reference examples [7][8][30]. The messaging examples send `Authorization: Bearer <token>` instead [23].

## The scopes

- **The current names** are `instagram_business_basic`, `instagram_business_manage_messages`, `instagram_business_manage_comments` and `instagram_business_content_publish` [3].
- **The old names** `business_basic`, `business_content_publish`, `business_manage_comments` and `business_manage_messages` were deprecated on January 27, 2025. Apps that kept using them can't call the Instagram endpoints [2][3].
- **What the bot needs:**
  - `instagram_business_basic` and `instagram_business_manage_messages` to send and receive messages [23].
  - `instagram_business_manage_comments` for comment webhooks and private replies [14][24].
  - It doesn't need `instagram_business_content_publish`.
- A commenter's `username` needs `instagram_business_manage_comments`, since August 27, 2024 [34].
- The App Dashboard also offers `instagram_business_manage_insights` [36]. The App Review page spells the publishing permission `instagram_business_content_publishing` [40], while the scope is `instagram_business_content_publish` [3].
- **Human Agent** is a separate feature, not a scope. App Review adds it automatically with `instagram_business_manage_messages` [36].

## Reading the account

```
GET https://graph.instagram.com/v27.0/me?fields=user_id,username&access_token=<TOKEN>
```

- **Fields** [7]:
  - `id`: the app user's app-scoped ID.
  - `user_id`: the Instagram professional account ID. "This ID is value of the `id` field received in webhook notifications for this account."
  - `username`, `name` and `profile_picture_url`.
  - `account_type`: `Business` or `Media_Creator`.
  - `followers_count`, `follows_count` and `media_count`.
- **Which ID to keep:** `user_id`. It matches `entry[].id` in webhooks [7]. The migration guide says the same: the account id is `user_id`, "not that response's `id` field, which is scoped to your app" [10].
- **The answer's shape is unclear.** The guide shows it inside `"data": [ ... ]` [7]. The `/me` reference says the call "translates to `GET /{user-id}`" [8], and that returns a plain object [33].
- **Accounts allowed:** Instagram professional accounts, which are business or creator accounts [1][33]. Personal accounts don't work [30][47]. No Facebook Page is needed [2].

## Subscribing the account to webhooks

**For the whole app, in the App Dashboard:**

- Go to Instagram > API setup with Instagram login > Configure webhooks. Enter the Callback URL and Verify token, click "Verify and save", then subscribe the fields [36][37].
- New setups are subscribed to these fields by default: `comments`, `live_comments`, `message_reactions`, `messages`, `messaging_optins`, `messaging_postbacks`, `messaging_referral` and `messaging_seen` [36].

**For each creator, after they sign in** [13]:

```
POST https://graph.instagram.com/v27.0/<IG_ID>/subscribed_apps
  ?subscribed_fields=messages,comments
  &access_token=<INSTAGRAM_USER_ACCESS_TOKEN>
```

```json
{ "success": true }
```

- `/me` can stand in for `<IG_ID>` [13]. The fields must be among those chosen in the App Dashboard [13].
- An account gets every field chosen for the app. Fields can't differ per account [13].
- `GET` and `DELETE` on `subscribed_apps` are documented only for Unified Login [10].

**Fields for Instagram Login** [14]:

- `comments`, `live_comments`, `message_echoes`, `message_reactions`, `messages`, `messaging_handover`, `messaging_optins`, `messaging_postbacks`, `messaging_referral`, `messaging_seen` and `standby`. `message_edit` was added in 2025 [15][17].
- `mentions` come inside `comments` notifications [14][15].
- `story_insights` isn't available with Instagram Login [14].
- The messaging guide spells two of them `messaging_reactions` and `messaging_referrals` [23]. The fields page says `message_reactions` and `messaging_referral` [14].

**Requirements** [13]:

- The app must be published ("Live") to get notifications for app users.
- The table lists Advanced Access for Instagram Login. Business Verification is "required for production access".
- Comment and mention notifications come only when the account that owns the post is public.
- The App Dashboard has a "Test" button per field that sends a sample notification.

## Checking a webhook

**The GET check** [13]:

```
GET <CALLBACK_URL>?hub.mode=subscribe&hub.challenge=1158201444&hub.verify_token=meatyhamhock
```

- `hub.mode` is always `subscribe`. `hub.verify_token` is the string typed into the App Dashboard. `hub.challenge` is a number [13].
- Check the token, then answer with the `hub.challenge` value [13].

**The signature on each POST:**

- The header is `X-Hub-Signature-256: sha256=<signature>` [13].
- The signature is an HMAC-SHA256 of the payload, made with "your app's App Secret". Compare it with everything after `sha256=` [13].
- **Meta signs the payload with escaped unicode, in lowercase hex digits.** The Messenger docs say so: `äöå` is sent as `äöå` [21]. So compute the HMAC on the raw body bytes, before parsing the JSON.
- **Which secret is unclear.** An Instagram Login app has two: the Meta app secret under App settings > Basic, and the "Instagram app secret" under Business login settings [3][37]. The docs only say "App Secret". Meta's sample webhook app copies the one from App settings > Basic [13].
- An extra mTLS check is optional. Meta's client certificate has the common name `client.webhooks.fbclientcerts.com` [13].

**Answering and retries:**

- Answer every notification with `200 OK` [13]. The Messenger docs say within 5 seconds [21]. The Instagram docs say answer before starting slow work [13].
- **Retries, Instagram page:** Meta retries a failed delivery "immediately, then try a few more times with decreasing frequency over the next 36 hours". After 36 hours it drops the notification [13]. The same page notes that Messenger notifications follow different rules [13].
- **Retries, Messenger page:** a few quick retries. If delivery still fails after 15 minutes, Meta sends an alert. After 1 hour of failures, Meta sends a "Webhooks Disabled" alert and unsubscribes the app from the Page or Instagram account, so it has to subscribe again [21]. The docs don't say clearly which of the two rules applies to Instagram messages.
- **Batches:** one POST can hold up to 1000 updates, but batching isn't guaranteed [13].
- **No event ID.** Meta says to expect duplicates [13]. Messages carry `message.mid` and comments carry the comment's `id` [15]; those are the only keys to de-duplicate on. Comments on boosted or ad posts can come twice [52].
- **Order:** messages can arrive out of order after failures. Use the `timestamp` field to order them [21].
- `entry[].time` is when Meta sent the notification, not when the thing happened [13][15].
- **Nothing is stored for later.** Meta keeps no history of notifications, so keep what's needed [13].

## What the webhooks contain

### Messages

The shape, from the Instagram Login examples [15]:

```json
{
  "object": "instagram",
  "entry": [
    {
      "id": "<CREATOR_IG_ID>",
      "time": 1569262486134,
      "messaging": [
        {
          "sender": { "id": "<FOLLOWER_IGSID>" },
          "recipient": { "id": "<CREATOR_IG_ID>" },
          "timestamp": 1569262485349,
          "message": { "mid": "<MESSAGE_ID>", "text": "omg where is this??" }
        }
      ]
    }
  ]
}
```

- `object` is `instagram`. `entry[].id` is the creator's Instagram professional account ID, the same as `/me`'s `user_id` [7][15].
- **Who is sender and who is recipient** [15]:
  - When the creator **receives** a message, `sender.id` is the follower's Instagram-scoped ID (IGSID) and `recipient.id` is the creator.
  - When the creator **sends** one, the two are swapped.
- **Times:** in these examples, `time` and `timestamp` are in milliseconds [15][18]. The mention examples use seconds [15].
- **The wrapper:** some examples wrap the body in a JSON array `[ { ... } ]` [15]. Others show a single object [16][18].

**The `message` object** [15]:

- `mid` is always there for a real message.
- It can also have:
  - `text`
  - `is_deleted: true`, when the follower deleted the message
  - `is_echo: true`, for messages the creator's account sent
  - `is_self: true`, for a test message to itself
  - `is_unsupported: true`
  - `quick_reply.payload`
  - `referral`, after a Click-to-Direct ad
  - `reply_to`
  - `attachments: [{ "type": ..., "payload": { "url": ... } }]`
- **Attachment types:** `media`, `audio`, `file`, `image` (image, gif or sticker), `video`, `share` (old post shares, ended after February 2026), `ig_post`, `story_mention`, `ig_reel`, `reel`, `story` and `ig_story` [15].
- **Disappearing photos** arrive as type `ephemeral`, without a URL [18].
- **GIFs and stickers:** the Messenger page says they trigger no webhook [18]. The Instagram page says `image` includes them [15].
- **Hand-offs:** a hand-off from Meta's own Business Agent can arrive as a `message` with `admin_text` and `handoff_reason`, and without `mid` or `text` [15].
- **Deleted messages:** Meta's terms say to delete a message when a webhook says it was deleted [46].

### A reply to a story

```json
"message": {
  "mid": "<MESSAGE_ID>",
  "text": "is breakfast included?",
  "reply_to": {
    "story": { "url": "<CDN_URL_FOR_THE_STORY>", "id": "<STORY_ID>" }
  }
}
```

- That is the shape [15][18]. Since 2025-12-12, `reply_to.story` can also hold `link_sticker_url`, the link sticker's URL in the story [17].
- **A reply to a message** has `"reply_to": { "mid": "<MESSAGE_ID>" }` instead [15]. The Messenger reference adds `is_self_reply` [19].
- **A story mention** is an attachment of type `story_mention` with `payload.url` [18].
- **The story's URL stops working** "after content is deleted or expired" [51]. A story lasts 24 hours [32].

### A shared post or Reel

A shared post, from Meta's sample [16]:

```json
"attachments": [
  {
    "type": "ig_post",
    "payload": {
      "ig_post_media_id": "18139494541428835",
      "title": "Build a workspace that attracts talent and supports your team with solutions made for growing businesses.",
      "url": "https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=18139494541428835={SIGNATURE}"
    }
  }
]
```

- `title` is the post's caption [16].
- From 2025-11-03 to 2026-02-01, a share came with both a `share` and an `ig_post` attachment. Since then only `ig_post` is supported [16].
- The Messenger reference names the post's id `id` (a number) for `post` and `ig_post`, not `ig_post_media_id` [19].
- **A shared Reel** has type `ig_reel`. Its `payload` has `url`, `title` and `reel_video_id`: "ID of the video associated with the attached reel" (a number) [19]. Meta's Instagram Messaging changelog says the same: "IG reel attachments will have type ig_reel and the attachment payload will include the title, url, and video id for the reel" [50]. Meta shows no full Instagram sample with `ig_reel`.
- **Carousels:** when someone shares one image from a carousel, the webhook carries the first image, which may not be the one they shared [18].
- **Older text on two pages** still says only the URL of a shared post is included [18][23].

### Echoes of the creator's own messages

```json
"messaging": [
  {
    "sender": { "id": "<CREATOR_IG_ID>" },
    "recipient": { "id": "<FOLLOWER_IGSID>" },
    "timestamp": 1569262485349,
    "message": { "mid": "<MESSAGE_ID>", "text": "<TEXT>", "is_echo": true }
  }
]
```

- That is the shape [15][22].
- **Every message the account sends comes back as an echo**, whether from the Instagram app or through the API [18]. Reactions get no echo [18].
- **The Instagram docs don't mention `app_id`** on echoes. On Messenger, echoes carry `app_id`, the app that sent the message, and `metadata`, the developer's own string [20]. The docs don't say whether Instagram echoes have them.
- **Telling the bot's messages from the creator's:** Creator Links can compare the echo's `mid` with the `message_id` its own send call returned [15][23]. Whether those two are equal is to be checked.
- **Two places for echoes:** the fields page lists a separate `message_echoes` field for Instagram Login [14]. The examples deliver echoes inside `messages` [15].

### Comments

What Meta's Instagram Login example shows [15][35]:

```json
{
  "object": "instagram",
  "entry": [
    {
      "id": "<CREATOR_IG_ID>",
      "time": "<TIME_META_SENT_THIS_NOTIFICATION>",
      "changes": [
        {
          "field": "comments",
          "value": {
            "id": "<COMMENT_ID>",
            "from": { "id": "<COMMENTER_IGSID>", "username": "<USERNAME>" },
            "text": "<COMMENT_TEXT>",
            "media": { "id": "<MEDIA_ID>", "media_product_type": "<MEDIA_PRODUCT_TYPE>" }
          }
        }
      ]
    }
  ]
}
```

- **The `changes` wrapper is a guess from the other examples.** Meta's Instagram Login example leaves out `changes` and puts `field` and `value` straight in the entry [15][35]. Every other comment example uses `changes: [{ field, value }]` [15][35].
- **Field names differ between examples.** The Facebook Login example calls the comment `comment_id` and adds `parent_id` when the comment answers another comment [15]. The IG Comment object has `id` and `parent_id` [34].
- `field` is `comments`, or `live_comments` for comments on a live video [15].
- `media.media_product_type` is one of `AD`, `FEED`, `STORY` or `REELS` [30]. Comments on ads also carry `ad_id`, `ad_title` and `original_media_id` [15].
- **@mentions** come inside `comments` notifications with Instagram Login [15]. Mentions on stories aren't supported [54].
- **The creator's own comments** also send comment webhooks to the creator's own account [22].

### Is a commenter's id the same as in messages?

- Probably yes. The docs call both ids "Instagram-scoped ID" (IGSID) [15][34].
- An IGSID is "specific to the person and the Instagram account they are interacting with". It is created when the person comments or sends a message [1].
- A private reply's answer returns the commenter's `recipient_id` as "The Instagram-scoped ID" [24].
- No page says outright that `from.id` in a comment equals `sender.id` in a message for the same person.

## Reading the creator's posts

```
GET https://graph.instagram.com/v27.0/<IG_ID>/media
  ?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp
  &access_token=<TOKEN>
```

- **The list:**
  - Without `fields`, it returns only ids, with `paging.cursors.before` and `after` [7].
  - It holds the 10,000 newest posts at most, without stories [31].
  - `since` and `until` filter by time [31].
- **One post:** `GET /<IG_MEDIA_ID>?fields=...` [30].
- **The fields** [30]:
  - `id` and `caption`.
  - `media_type`: `CAROUSEL_ALBUM`, `IMAGE` or `VIDEO`.
  - `media_product_type`: `AD`, `FEED`, `STORY` or `REELS`.
  - `media_url`, `permalink`, `shortcode` and `thumbnail_url` (videos only).
  - `timestamp`, in ISO 8601, like `2019-09-26T22:36:43+0000`.
  - `username`, `owner`, `comments_count`, `like_count`, and a `children` edge for carousels.
- **Two fields may not work with Instagram Login.** The reference marks `caption` and `media_product_type` as "Available for Instagram API with Facebook Login only" [30].
- **Captions lose the @.** They show `@` only if the app user can do admin tasks on the app [30]. So "@hotelalma" in a caption may come back as "hotelalma".
- **`media_url` can be missing.** Since 2026-07-30, a video with copyrighted or licensed audio has none, even on the creator's own post. Use `permalink` or `thumbnail_url` instead [17][30].
- **Stories:**
  - `GET /<IG_ID>/stories` returns only stories from the last 24 hours. Live stories and reshared stories aren't returned [32].
  - The stories page lists only Facebook Login permissions. It doesn't say whether this works with Instagram Login [32].
  - The docs don't say whether a story can be read by its id after it expires. The URL in a story reply stops working once the story expires [51].
- **Other accounts' posts can't be read.**
  - A permission only covers data the app user created. A few endpoints give limited public data [1].
  - IG Media only works for posts owned by professional accounts, not personal ones [30].
  - Business Discovery and Hashtag Search belong to the Facebook Login setup [1][53]. Instagram Login doesn't support Hashtag Search [1].
  - So for a post that another account shared in a message, Creator Links has only the webhook's `url`, `title` and media id [16]. The docs don't say whether `GET /<ig_post_media_id>` works for such a post.
- **Conversations:** `GET /me/conversations?platform=instagram` lists conversations. Messages can be read with `GET /<MESSAGE_ID>?fields=id,created_time,from,to,message` [29]. Only the 20 newest messages of a conversation can be read in detail [29].
- **A follower's profile:** `GET /<IGSID>?fields=name,username,profile_pic,follower_count,is_user_follow_business,is_business_follow_user` [28]. This works only after the person messaged the account, or tapped an icebreaker or menu item. A comment isn't enough [28].

## Sending a message

```
POST https://graph.instagram.com/v27.0/<IG_ID>/messages
Authorization: Bearer <INSTAGRAM_USER_ACCESS_TOKEN>
Content-Type: application/json
```

- `/me/messages` works too [23].
- **An answer to a message:**

```json
{ "recipient": { "id": "<IGSID>" }, "message": { "text": "<TEXT_OR_LINK>" } }
```

- **A private reply to a comment** uses the comment's id instead of a person's id [24]:

```json
{ "recipient": { "comment_id": "<COMMENT_ID>" }, "message": { "text": "<TEXT>" } }
```

- **A reply to one message in the chat** adds a top-level `"reply_to": { "mid": "<MESSAGE_ID>" }` [23].
- **The answer** is the same for both [23][24]:

```json
{ "recipient_id": "<IGSID>", "message_id": "<MESSAGE_ID>" }
```

- **Length:** the text must be UTF-8 and at most 1000 bytes. Links must be valid URLs [23]. This counts bytes, not characters: "ä" takes 2 bytes and many emoji take 4.
- **Rate limits, per Instagram account** [1]:
  - Text, links, reactions and stickers: 100 calls a second.
  - Audio or video: 10 calls a second.
  - Private replies to comments on posts and Reels: 750 calls an hour.
  - Private replies on Live: 100 calls a second.
  - Conversations API: 2 calls a second.
  - Other calls (not messaging): 4800 × the account's impressions, per 24 hours [1].
- **Folders:** a conversation answered through the API moves to the "General" folder. Messages count as read only after a reply is sent [23][46].
- **No group chats** [23].
- **Other things it can send:** images (up to 10), audio, video, PDF, the account's own posts (`MEDIA_SHARE`), reactions, typing indicators and templates [17][23].

## The rules

- **The follower writes first.** The bot can only answer after the person has written to the account [23].
- **24 hours.** Answers must go out within the "standard messaging window": 24 hours for most actions. After a person's first message from a Click-to-Direct ad, it can last up to 7 days [1][23][25].
- **What opens the window** [25]:
  - a message to the account
  - a click on an `ig.me` link into an existing conversation
  - a reaction to a message
  - a comment on a post
- **Comments are different.** A comment allows one private reply, within 7 days of the comment [24]. On Live, replies work only while the broadcast runs [24]. More messages are allowed only after the person answers, and only within 24 hours of that answer [24][52].
- **Use `comment_id` for commenters.** Sending to a commenter's `id` before they have messaged the account fails with "User consent is required to access user profile." [28]
- **Where private replies land:** in the person's inbox if they follow the account, otherwise in Requests. The message includes a link to the post [24].
- **Human Agent:**
  - The `human_agent` tag lets a person, not a bot, answer within 7 days of the user's message. It is for cases like a business closed for the weekend [1].
  - It needs the Human Agent feature through App Review [36][40].
  - Meta's message-tag page says automated messages are a disallowed use, and only apps that passed App Review get the permission (quoted in search results) [49].
  - The Instagram Login docs don't show the request body for the tag [23].
- **No promotions with tags.** Within the window, messages may contain promotional content [25]. Tagged messages (outside the window) may not: no "deals, offers, coupons, and discounts" [25].
- **Saying it's a bot.** Where the law requires it, a bot must say so at the start of a conversation, after a long gap, and when a chat moves from a person to a bot. Meta names California and Germany. Examples: "You are talking to a bot." Meta recommends it everywhere [23][46].
- **A way to reach a person.** Instagram messaging apps must offer a path to a human agent [46]. The Instagram Login page describes the same choice: one app with its own inbox, or several apps with the Handover Protocol [23].
- **"Allow access to messages."** The creator must turn this on in Instagram. If it's off, sends fail with code 200, subcode 2534041 [26][47].
- **Outside the window** the send fails with code 10, subcode 2534022: "This message is sent outside of allowed window." [26]

## Errors

- **The error shape** [26]:

```json
{ "error": { "message": "Invalid OAuth access token.", "type": "OAuthException", "code": 190, "error_subcode": 1234567, "fbtrace_id": "BLBz/WZt8dN" } }
```

- **Where the codes are listed:** the Instagram Login messaging guide has no list of error codes [23], and the Instagram Platform error page covers publishing only [27]. Messenger's list has the Instagram messaging codes [26]:
  - `10` / `2534022`: sent outside the allowed window.
  - `100` / `2534014`: "No matching Instagram user". Use an IGSID, not an Instagram user ID.
  - `100` / `2534015`: invalid message data.
  - `100` / `2534025`: "The comment is invalid for a private reply".
  - `100` / `2534029`: the business is blocked from the Instagram Messaging API.
  - `100` / `2534037`: another app owns the conversation.
  - `200` / `2534041`: the account owner turned off access to Instagram messages.
  - `551`, and `551` / `1545041`: the person isn't available, or blocked the account.
  - `613` / `2534040`: rate limit reached.
  - `4`: app request limit reached.
  - `190`: invalid access token.
  - `2`: temporary error; it can also mean the person blocked the business.
- **Sending several images** to an account that doesn't have the feature yet gave `2534068` during the 2025 rollout [17].
- **Personal accounts** get "(#10) Access is denied because the instagram account type is not business or creator." That message is from the Unified Login page [47].

## When a creator disconnects or asks for deletion

- **Where to set the URLs:** App Dashboard > Instagram > API setup with Instagram login > Set up Instagram business login > Business login settings. There are fields for the "Deauthorize callback URL" and the "Data deletion request URL" [36][37].
- **Deauthorize:**
  - The URL "will be pinged" when someone removes the app [39].
  - The Instagram docs don't describe the body. The docs don't say whether it carries a `signed_request` or what to answer.
- **Data deletion** [38]:
  - Meta sends an HTTPS `POST` with a form field `signed_request`.
  - `signed_request` is `<signature>.<payload>`, both base64url. Split it on the first `.`.
  - The signature is an HMAC-SHA256 of the payload part, still encoded, made with the app secret. Compare it with the decoded signature bytes.
  - The decoded payload looks like this:

```json
{ "algorithm": "HMAC-SHA256", "expires": 1291840400, "issued_at": 1291836800, "user_id": "218471" }
```

- **Which user id:** the general page says it carries "an app-scoped ID" [38]. For Instagram Login, the docs don't say whether that is `/me`'s `id` (app-scoped) or `user_id` (the account ID). Storing both at sign-in covers either case.
- **Which secret:** the docs don't say which of the two app secrets signs it for Instagram Login.
- **The answer** must be JSON with a status page URL and an alphanumeric confirmation code [38]:

```json
{ "url": "https://<your-site>/deletion?id=abc123", "confirmation_code": "abc123" }
```

- **The status page** must explain the request's status in plain words, including any reason for not deleting [38].
- **A callback isn't required.** Meta requires either a deletion callback or a page with deletion instructions [38].
- **How a person asks:** the page only describes the Facebook path (Settings & Privacy > Apps and Websites > Send Request) [38]. The docs don't say how an Instagram user does it.

## App Review and testers

- **Standard Access** is the default. Permissions can only be requested from people with a role on the app [41]. It is enough for accounts the developer owns or manages and has added in the App Dashboard [1][3].
- **Advanced Access** is needed to serve accounts the developer doesn't own or manage. It needs App Review and Business Verification [1][40][41]. A "Tech Provider" serving several businesses with Instagram Login must go through App Review [40].
- **What App Review asks for** [40]:
  - an app Meta can load and test from outside
  - the login button visible in the app and in the screencast
  - the use case, step by step
  - at least one successful API call per permission
  - a screencast per permission
  - in the app settings: a 1024×1024 icon, the privacy policy URL, a category and a business email
  - login steps and test credentials for the reviewers
- **Only web** (including mobile web) is supported for Instagram Login [40].
- **Data Use Checkup:** apps with Advanced Access must complete it once a year [41].
- **Business Verification** is done in Meta Business Manager, starting from App settings > Basic > Verification [44]. The app must be connected to a verified business "before you can publish your app" [36].
- **Live mode:** webhooks need a published app [13][18][37].
  - The Messenger page says the app "must be published, regardless of app review status".
  - Without review, webhooks are only sent for people with a role on the app [18].
  - A Live app can ask anyone for permissions, but only for permissions that passed App Review [42].
- **Testers:**
  - In the Instagram Login setup, add the Instagram account under "Generate access tokens". It "must be public", and several accounts can be added for several testers. Roles are managed under App Roles > Roles or in the API setup page [36].
  - The Unified Login pages describe the invite as an "Instagram Tester". The person accepts on instagram.com under Settings > Website permissions > Apps and websites > Tester Invites. Up to 50 [10][12].
  - Most apps can have 50 testers. An app linked to a verified business can have 500 testers and analytics users combined [43].
  - Testers can grant any permission while the app is in development [43].
- **Message testers** need a role on the app, must grant all the permissions, and need a role on the Instagram account [23].
- **Who can write in Standard Access:** "Apps with Standard Access can only interact with people who have a role on the app" [46]. On private replies: "Standard Access apps can only access data for people who have a role on the app" [52]. So in a test, the followers who write may need a role too.

## Privacy policy

- **Every app needs one.** The privacy policy URL goes in the App Dashboard settings. It must be public, reachable by Meta's crawler, and not geo-blocked (Meta Platform Terms 4.a) [45].
- **What it must say:** what data is collected, how it's used and why, and how people ask for deletion. The page must be clearly marked as a privacy policy, and must be the app's own [45].
- **Broken links break the rules.** Meta enforces against them [45].
- **App settings come first.** The icon, privacy policy URL and category must be filled in before the app can be published [37][40].

## Unified Login, for a new app

The setup Meta now offers new apps. Checked again on 2026-12-01, from Meta's Unified Login pages [10][11][12][47][48][56][57][58] and Facebook Login for Business, which it's built on [59]. What differs from Instagram Login:

### In the App Dashboard

- **The app** must be owned by a business portfolio and have the "Manage messaging & content on Instagram" use case. Only then does the tab **API setup with Unified login** appear. New business-type apps use Facebook Login for Business automatically [12].
- **Where:** Use cases > Manage messaging & content on Instagram > Customize > API setup with Unified login. The tab has four steps: configure your app, generate access tokens, configure webhooks, and App Review [10][12].
- **The configuration** is the list of permissions and assets the app asks for. Its id is the `config_id` [12][48].
  - "Create new configuration" asks for an Instagram account, an ad account that clients can skip, and six permissions: `instagram_basic` and `instagram_manage_messages` (always included), `instagram_manage_comments`, `instagram_content_publish`, `ads_management` and `ads_read` [12][57].
  - Creator Links needs only the first three. The others can be removed with "Edit permissions" in the configuration's preview [12].
  - The preview also shows the token's type and when it expires [12].
  - Then "Use this configuration", the Redirect URL, Save, and copy the Login URL [12].
  - The `config_id` isn't a secret: it gives no access to data [12][48].
- **An older Facebook Login for Business configuration** works too if it has the label "Instagram Login Compatible" [12][47].

### 1. The login link

```
https://www.facebook.com/dialog/oauth
  ?client_id=<META_APP_ID>
  &config_id=<CONFIG_ID>
  &redirect_uri=<REDIRECT_URI>
  &response_type=code
  &prompt=login
  &state=<CSRF_VALUE>
```

- `client_id` is the Meta app id, not an Instagram app id [12].
- `redirect_uri` must match the Redirect URL saved with the configuration [12][47].
- There is no `scope`: the configuration holds the permissions [59].
- `prompt=login` always shows both the Facebook and the Instagram option. Without it, someone already logged in to Facebook continues as that Facebook account [12][56]. Creator Links sends it, because creators think of Instagram first.
- `display=popup` is optional [12]. Creator Links doesn't use it: the page itself goes to Meta and back.
- `state` isn't in the Unified Login pages. Facebook's login flow takes it and sends it back with the code [39].

### 2. What the creator sees

From Meta's "Business onboarding" page [56]. The screens depend on the configuration, so they may not all appear.

1. **Log in** with Instagram or Facebook. Instagram login opens in the browser, not the Instagram app, so the creator needs their Instagram password.
2. **Pick a business portfolio.** Every Instagram professional account already has one [10]. Many people think of their business as just their Instagram account, so Meta suggests telling them first [56].
3. **Pick the Instagram account to share.** They can pick more than one. If there's only one, it can be picked for them.
4. **Other assets**, like an ad account, only if the configuration asks for them. They can skip the ad account.
5. **Review the permissions.** Someone who logged in with Instagram may also see "Allow access to messages" if it's off. Someone who logged in with Facebook turns it on in the Instagram app [56][10].
6. **Back to the redirect URL** with a `code`, or, on cancel, with `error=access_denied`, `error_reason=user_denied` and `error_description=Permissions+error.` [39].

### 3. The code swap

```
GET https://graph.facebook.com/v27.0/oauth/access_token
  ?client_id=<META_APP_ID>
  &client_secret=<META_APP_SECRET>
  &redirect_uri=<REDIRECT_URI>
  &code=<CODE>
```

- It uses the Meta app id and secret, not the Instagram ones, from the server only [12][48].
- The Unified Login pages leave out `redirect_uri`. Facebook's login flow says it's required and must be the same as in the link [39]. Creator Links sends it.
- The answer is `{ "access_token": ..., "token_type": ..., "expires_in": ... }` [39].
- **The token** is a "Business Integration System User Access Token", shown as "System-user access token (SUAT)" in the dashboard. It belongs to the client's business portfolio, not to the person who logged in, and covers every asset they shared [48][59].

### 4. Does the token expire?

- **It depends on the configuration,** chosen when it's made and shown in its preview [12][48]. Facebook Login for Business says these tokens "default to never expire" [59].
- **Renewing one that expires** needs Meta's token management API: `POST /<CLIENT_BUSINESS_ID>/system_user_access_tokens`, with the `business_management` permission and an `appsecret_proof`. `set_token_expires_in_60_days` makes a new token last 60 days [59]. Creator Links doesn't ask for `business_management`, so the configuration should use a token that never expires.
- **Checking a token:** `GET https://graph.facebook.com/debug_token?input_token=<TOKEN>&access_token=<APP_ID>|<APP_SECRET>` answers `data.expires_at`, `data.scopes`, `data.is_valid` and `data.user_id` [39]. The docs show `expires_at` as a time; whether a token that never expires answers `0` is to be checked.
- **It stops working** when the client removes the app from their business portfolio (Business settings > Integrations > Connected apps [59]), or moves the Instagram account to another business portfolio. Then stop retrying and ask them to connect again [48][47].

### 5. Finding the Instagram account

- **`/me` isn't the Instagram account** with this token: it's the business integration system user [12][48].
- **The client's business:** `GET /v27.0/me?fields=client_business_id` answers `{ "client_business_id": ..., "id": "<APP_SCOPED_ID>" }`. Meta says to store it with the token, for the token management API [12][59].
- **The Instagram accounts:** `GET /v27.0/me/assigned_instagram_accounts?fields=id,username` answers `{ "data": [ { "id": ..., "username": ... } ], "paging": ... }`. It needs `instagram_basic` [12].
- **That `id`** is the same as Instagram Login's `user_id` [10], and the same as `entry[].id` in the webhooks [15].
- **Several accounts:** a client can share more than one, one token covers them all, and each must be subscribed to webhooks [10][12]. Accounts in another business portfolio need a separate connection and get a separate token [56].

### 6. The permissions

| Instagram Login | Unified Login |
|---|---|
| `instagram_business_basic` | `instagram_basic` |
| `instagram_business_manage_messages` | `instagram_manage_messages` |
| `instagram_business_manage_comments` | `instagram_manage_comments` |
| `instagram_business_content_publish` | `instagram_content_publish` |
| `instagram_business_manage_insights` | `instagram_manage_insights` |

- That mapping is Meta's [10][57].
- **The bot needs** `instagram_basic`, `instagram_manage_messages` and `instagram_manage_comments`. Private replies need `instagram_manage_messages` as well as `instagram_manage_comments` [24].
- **The code swap doesn't list the permissions** granted [39]. `debug_token` does, in `scopes` [39].

### 7. The calls

All go to `https://graph.facebook.com/v27.0` with the token, and with the Instagram account's id in the path instead of `/me` [10][48].

- **Posts:** `GET /<IG_ID>/media?fields=...` [31], and one post with `GET /<IG_MEDIA_ID>?fields=...` [30]. IG Media lists Unified Login with `instagram_basic` [30]. But `caption` and `media_product_type` still say "Available for Instagram API with Facebook Login only" [30]; whether that includes Unified Login isn't said.
- **A follower's @name:** the Instagram Login page uses `graph.instagram.com` [28], and Messenger's version uses `GET graph.facebook.com/<IGSID>?fields=...` with a Page token [60]. Neither names Unified Login. Creator Links tries `GET /<IGSID>?fields=username` with the Unified Login token; if that fails, the creator's list shows no name.
- **Sending:** `POST /<IG_ID>/messages` with the same body as Instagram Login [10][23]. "Most request bodies stay the same" [10].
- **A private reply:** the same call with `"recipient": { "comment_id": ... }`. Meta's private-reply page lists Unified Login with this token and host [24].
- **Message ids** have a different format from Instagram Login's [10].
- **Subscribing an account:** `POST /<IG_ID>/subscribed_apps` with `subscribed_fields=messages,comments` and the token. `subscribed_fields` is required, and the answer is `{ "success": true }` [13][10]. `GET` checks the subscription, `DELETE` removes it [10]. Instagram tokens and `graph.instagram.com` don't work for this [13].

### 8. Webhooks

- **Where the address goes:** "Configure webhooks" on the API setup with Unified login tab [12][13]. The migration guide says these notifications use the callback URL of the Meta app's own **Webhooks > Instagram** object, not the one under API setup with Instagram login [10]. The same address can serve both setups [58].
- **Fields** and the permission each needs: `comments`, `live_comments` and `mentions` need `instagram_manage_comments`; `messages`, `message_reactions`, `messaging_postbacks`, `messaging_referral` and `messaging_seen` need `instagram_manage_messages` [14][10].
  - There is no `message_echoes` field. Echoes come inside `messages` with `is_echo` [18].
  - Mentions come in their own `mentions` field, not inside `comments` [15].
- **The format** is Facebook Login for Business's [10][15]:
  - **Comments** always come in a `changes` list. The comment's id is `comment_id`, a reply carries `parent_id`, and there's no time apart from `entry[].time` [15]:

```json
{
  "object": "instagram",
  "entry": [
    {
      "id": "<CREATOR_IG_ID>",
      "time": 1520622968,
      "changes": [
        {
          "field": "comments",
          "value": {
            "from": { "id": "<COMMENTER_IGSID>", "username": "<USERNAME>" },
            "comment_id": "<COMMENT_ID>",
            "parent_id": "<PARENT_COMMENT_ID>",
            "text": "<COMMENT_TEXT>",
            "media": { "id": "<MEDIA_ID>", "media_product_type": "<MEDIA_PRODUCT_TYPE>" }
          }
        }
      ]
    }
  ]
}
```

  - **Messages** have the same `messaging` shape as with Instagram Login: `entry[].id` and `recipient.id` are the creator's account, `sender.id` the follower's IGSID [18].
  - **Shared posts:** Messenger's page says "only the URL for the shared media or post is included" [18], and lists `share`, `ig_reel` and `reel` as types. Meta's share sample shows a URL whose `asset_id` is the post's id [16]. Creator Links takes the post's id from that URL when the share has no id of its own.
- **The signature** is made with "your app's App Secret" [13]. A Unified Login app has only the Meta app secret (App settings > Basic); its code swap uses it too [12]. So for Unified Login that question is settled.
- **A known gap:** `messages` may not arrive when the client shares the Instagram account but not its linked Facebook Page, even when subscribing worked. Meta's workaround is a second configuration that asks for the Page and `pages_show_list`, which needs a Facebook login. Missed messages can be read with `GET /<IG_ID>/conversations?fields=messages{id,created_time,from,to,message}` [13][47]. Accounts without a linked Page aren't affected [13].

### 9. Disconnecting and deleting data

- **Data deletion:** the "Data Deletion Request URL" is in the app's Basic settings [38]. The `signed_request` is signed with the app secret [38], which for Unified Login is the Meta app secret.
- **Deauthorize:** the Unified Login pages don't mention it. Facebook's login flow says it's set in the App Dashboard [39]. Instagram Login has it under Business login settings [37], which Unified Login doesn't use. Facebook Login for Business > Settings is the likely place.
- **Which id they name:** for a Facebook user it's that person's app-scoped id [38]. With a system-user token, a client removes the app in their business portfolio's Integrations > Connected apps [59]. The docs don't say whether that calls either callback, or which id it sends.
- **Unsubscribing** one account: `DELETE /<IG_ID>/subscribed_apps` [10].

### 10. Testing

- The app must be owned by a business portfolio. Meta's test users aren't supported; testing needs a real professional account [12].
- **Testers:** "Generate access tokens" > Add account invites an Instagram account as an "Instagram Tester", up to 50. The person accepts on instagram.com: Settings > Website permissions > Apps and websites > Tester Invites [10][12].
- **Access:** saving the configuration gives Standard Access, enough for people with a role on the app. Everyone else needs Advanced Access through App Review, and the app in Live mode [12][57].
- **Webhooks** still need a Live app [13].

### Not supported yet

At launch, Unified Login doesn't support [10]:

- the Handover Protocol
- switching a personal account to professional during login
- logging in through the Instagram app
- the App Dashboard's API integration helper

## To check with a real account

1. **Which setup does Flamur's new app get?** Meta says new apps can't set up Instagram Login [10]. Creator Links supports both; pick the one the App Dashboard offers.
2. **Webhooks before Business Verification:** do testers' messages and comments arrive while the app is in Development mode? Or must the app be Live, which needs a verified business [13][18][36]?
3. **Followers without a role:** in Standard Access, do they trigger webhooks, and can they be answered [46][52]?
4. **The code swap's answer (Instagram Login):** flat `{access_token, user_id, permissions}` or wrapped in `data: [...]` [3]? Is `user_id` a string or a number? Is it the app-scoped `id` or the account's `user_id` [3][10]? Same questions for `/me` [7].
5. **Which app secret** signs `X-Hub-Signature-256` and `signed_request` with Instagram Login: the Meta app secret or the Instagram app secret [13][38]? With Unified Login there's only the Meta app secret.
6. **The comments payload (Instagram Login):** is there a `changes` wrapper? Is the comment `id` or `comment_id`? Is `parent_id` there for replies [15][35]? With Unified Login, Meta's example has `changes`, `comment_id` and `parent_id` [15].
7. **Same id?** Is a commenter's `from.id` the same as their `sender.id` in messages [1][15]?
8. **Echoes:** do Instagram echoes carry `app_id`? Does the echo's `mid` equal the `message_id` from the send call? Do echoes come under `messages` or need `message_echoes` [14][15][20]?
9. **Shared posts:** is it `ig_post_media_id` or `id` [16][19]? With Unified Login, is there an id at all, or only the URL [18]? Is the URL's `asset_id` the post's id [16]? Does `GET /<that id>` work for the creator's own post, and for another account's post? Does `title` hold the full caption?
10. **Shared Reels:** is `reel_video_id` the same as the Reel's media id from `/<IG_ID>/media` [19]?
11. **Fields:** do `caption` and `media_product_type` work with Instagram Login, and with Unified Login [30]? Does `/stories` work [32]? Can a story be read by its id after 24 hours?
12. **Story URLs:** how long does the URL in a story reply keep working [51]?
13. **The `human_agent` tag:** what is the exact request body [1][23]?
14. **Retries for Instagram messages:** 36 hours of retries, or unsubscribed after 1 hour of failures [13][21]?
15. **The deauthorize callback:** what is its body? And which id comes in the data-deletion `user_id` for an Instagram user [38][39]? With Unified Login: where is the deauthorize URL set, is it called when a creator removes the app under Business settings > Integrations > Connected apps, and which id does each callback send [38][39][59]?
16. **The creator's own comment replies:** do they come back as `comments` webhooks? If so, the bot must skip them, so it doesn't answer itself [22].
17. **Body and times:** is the webhook body an object or an array? Are times in seconds or milliseconds [15][18]?
18. **Deletion requests:** how does an Instagram user ask for data deletion [38]?
19. **Unified Login's token:** does a configuration made with "Create new configuration" give a token that never expires? Does `debug_token` answer `expires_at: 0` for it, and list the granted permissions in `scopes` [39][48][59]?
20. **Unified Login's messaging gap:** do `messages` arrive when the creator shares only the Instagram account, not its linked Facebook Page [13][47]?
21. **A follower's @name with Unified Login:** does `GET /<IGSID>?fields=username` work with the system-user token [28][60]?
22. **Several accounts:** when a creator shared several Instagram accounts, can they pick only one when they connect again [56]?

## Sources

Meta publishes each docs page also as Markdown, at the same address with `.md` at the end. These pages were read that way. Two Messenger pages don't load as text; for those, the quote comes from search results, as marked.

1. Instagram Platform overview: https://developers.facebook.com/documentation/instagram-platform/overview
2. Instagram API with Instagram Login: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login
3. Business Login for Instagram: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login
4. OAuth Authorize reference: https://developers.facebook.com/documentation/instagram-platform/reference/oauth-authorize
5. Access Token reference: https://developers.facebook.com/documentation/instagram-platform/reference/access_token
6. Refresh Access Token reference: https://developers.facebook.com/documentation/instagram-platform/reference/refresh_access_token
7. Get started with the Instagram API with Instagram Login: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/get-started
8. /me reference: https://developers.facebook.com/documentation/instagram-platform/reference/me
9. Graph API changelog (versions and dates): https://developers.facebook.com/documentation/development/graph-api/changelog
10. Migrate to the Instagram API with Unified Login: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/migration-guide
11. Instagram API with Unified Login: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login
12. Get started with the Instagram API with Unified Login: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started
13. Set up Instagram Webhooks: https://developers.facebook.com/documentation/instagram-platform/webhooks/setup
14. Instagram webhook fields and permissions: https://developers.facebook.com/documentation/instagram-platform/webhooks/fields
15. Instagram webhook notification examples: https://developers.facebook.com/documentation/instagram-platform/webhooks/examples
16. Instagram post shares: attachment type transition: https://developers.facebook.com/documentation/instagram-platform/webhooks/new
17. Instagram Platform changelog: https://developers.facebook.com/documentation/instagram-platform/changelog
18. Webhooks for Instagram Messaging (Messenger Platform): https://developers.facebook.com/documentation/business-messaging/instagram-messaging/webhooks
19. messages webhook event reference (Messenger Platform): https://developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks/webhook-events/messages
20. message_echoes webhook event reference (Messenger Platform): https://developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks/webhook-events/message-echoes
21. Meta Webhooks for Messenger Platform (signature, retries): https://developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks
22. Self Messaging: https://developers.facebook.com/documentation/instagram-platform/self-messaging
23. Send Messages (Instagram API with Instagram Login): https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/messaging-api
24. Send a Private Reply to a Commenter: https://developers.facebook.com/documentation/instagram-platform/private-replies
25. Send a message, Messenger Platform (standard messaging window, message tags): https://developers.facebook.com/documentation/business-messaging/messenger-platform/send-messages
26. Common Error Codes, Messenger Platform: https://developers.facebook.com/documentation/business-messaging/messenger-platform/error-codes
27. Instagram Platform error codes: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/error-codes
28. Instagram User Profile API: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/messaging-api/user-profile
29. Get Conversations: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/conversations-api
30. IG Media reference: https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media
31. IG User Media reference: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media
32. IG User Stories reference: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/stories
33. IG User reference: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user
34. IG Comment reference: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-comment
35. Comment Moderation: https://developers.facebook.com/documentation/instagram-platform/comment-moderation
36. Create a Meta app for the Instagram API: https://developers.facebook.com/documentation/instagram-platform/create-an-instagram-app
37. Customize the Manage messaging and content on Instagram use case: https://developers.facebook.com/documentation/development/create-an-app/instagram-use-case
38. Data Deletion Request Callback: https://developers.facebook.com/documentation/development/create-an-app/app-dashboard/data-deletion-callback
39. Manually Build a Login Flow (the code swap, a cancelled login, `debug_token`, and "Detecting When People Uninstall Apps"): https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow
40. App Review for Instagram API: https://developers.facebook.com/documentation/instagram-platform/app-review
41. Access Levels: https://developers.facebook.com/documentation/development/graph-api/overview/access-levels
42. App Modes: https://developers.facebook.com/documentation/development/build-and-test/app-modes
43. App Roles: https://developers.facebook.com/documentation/development/build-and-test/app-roles
44. Business Verification: https://developers.facebook.com/documentation/development/release/business-verification
45. Privacy Policy Expectations: https://developers.facebook.com/documentation/development/terms-and-policies/privacy-policy
46. Overview of Instagram Messaging API (Messenger Platform): https://developers.facebook.com/documentation/business-messaging/instagram-messaging/overview
47. Unified Login, Eligibility and troubleshooting: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/eligibility-and-troubleshooting
48. Unified Login, Authentication and access tokens: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/authentication
49. Messenger Platform, message tags (Human Agent tag; quoted in search results, the page doesn't load as text): https://developers.facebook.com/docs/messenger-platform/send-messages/message-tags/
50. Instagram Messaging changelog (the `ig_reel` payload; quoted in search results, the page doesn't load as text): https://developers.facebook.com/documentation/business-messaging/instagram-messaging/changelog/
51. Messenger Platform overview ("CDN URLs ... stops returning media after content is deleted or expired"): https://developers.facebook.com/documentation/business-messaging/messenger-platform/overview
52. Private replies, Instagram Messaging (Messenger Platform): https://developers.facebook.com/documentation/business-messaging/instagram-messaging/features/private-replies
53. Instagram Platform docs index (lists Business Discovery and Hashtag Search under Facebook Login): https://developers.facebook.com/documentation/instagram-platform/llms.txt
54. Mentions, Instagram API with Instagram Login: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/mentions
55. Creator Links' own bot plan (not a Meta page; cited only for what the plan assumes): docs/instagram-bot-plan.md
56. Unified Login, Business onboarding: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/business-onboarding
57. Unified Login, Permissions: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/permissions
58. Unified Login, Migration (for any existing setup): https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/migration
59. Facebook Login for Business (system-user tokens, their expiry and the token management API): https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business
60. User profile API, Instagram Messaging (Messenger Platform): https://developers.facebook.com/documentation/business-messaging/instagram-messaging/features/user-profile

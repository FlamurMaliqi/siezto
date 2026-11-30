import { createHmac, randomBytes } from "node:crypto";
import { pretendPicture } from "./pretend-picture";

// A pretend Instagram that follows Meta's documentation for the Instagram
// API with Instagram Login (docs/research/instagram.md), to build and test
// the creator's assistant without a Meta app. It keeps one creator's account
// in memory: its posts and stories, the followers who write to it, the
// approval, tokens, and every message sent. Its own page (/) acts as a
// follower: comment on a post, send a message, reply to a story, share a
// post. Each one sends Creator Links a signed webhook, just like Instagram.
// `npm run fake-instagram` runs it on a laptop; tests call it directly.

// The pretend app's settings. Only for this fake, never for a real Instagram.
export const fakeInstagramApp = {
  appId: "fake-instagram-app",
  appSecret: "fake-instagram-secret",
  verifyToken: "fake-verify-token",
};

export const graphVersion = "v27.0";

export type FakeInstagramOptions = {
  // Sends a webhook or a callback to Creator Links. The server uses fetch;
  // tests hand it straight to the route.
  deliver: (request: Request) => Promise<Response>;
  // Where Creator Links runs, and where this pretend Instagram runs.
  appUrl: string;
  selfUrl: string;
  now?: () => number;
};

export type FakePost = { id: string; caption: string; kind: "IMAGE" | "VIDEO"; postedAt: number; colour: [number, number, number] };
export type FakeStory = { id: string; shows: string; postedAt: number; colour: [number, number, number] };
export type FakeChatLine = { mid: string; from: "follower" | "creator"; text: string; at: number; byApp: boolean };

const hour = 60 * 60 * 1000;
const day = 24 * hour;

export function createFakeInstagram(options: FakeInstagramOptions) {
  const now = options.now ?? Date.now;
  const selfUrl = options.selfUrl.replace(/\/+$/, "");
  const appUrl = options.appUrl.replace(/\/+$/, "");
  // The creator's account. appUserId is the app-scoped id the sign-in
  // answers with; instagramId is the one webhooks name.
  const account = { appUserId: "1000000000000001", instagramId: "17841400000000042", username: "sara.travels" };
  const start = now();
  const state = {
    approved: false,
    // While on, sends fail like an account that turned off message access.
    messagesOff: false,
    codes: new Map<string, { redirectUri: string; used: boolean; at: number }>(),
    shortTokens: new Map<string, number>(),
    tokens: new Map<string, { issuedAt: number; expiresAt: number }>(),
    subscribedFields: [] as string[],
    posts: [
      { id: "18000000000000001", caption: "Golden hour on the rooftop of @hotelalma ✨ Lisbon, you have my heart. #lisbon #alfama", kind: "IMAGE", postedAt: start - 2 * day, colour: [214, 140, 70] },
      { id: "18000000000000002", caption: "Waking up to the river in Porto. Casa Azul, thank you for the warmest welcome 💙", kind: "IMAGE", postedAt: start - 6 * day, colour: [60, 110, 190] },
      { id: "18000000000000003", caption: "Breakfast with a view. Guess where? 👀", kind: "VIDEO", postedAt: start - 2 * day - 3 * hour, colour: [230, 200, 120] },
      { id: "18000000000000004", caption: "New linen shirt, who dis 😎", kind: "IMAGE", postedAt: start - 9 * day, colour: [200, 200, 190] },
    ] as FakePost[],
    stories: [
      { id: "17900000000000001", shows: "A rooftop pool at sunset with Hotel Alma's sign, Lisbon", postedAt: start - 3 * hour, colour: [220, 120, 80] },
      { id: "17900000000000002", shows: "A breakfast table with pastries and coffee", postedAt: start - 2 * day - 2 * hour, colour: [240, 220, 160] },
    ] as FakeStory[],
    followers: [
      { id: "6100000000000001", username: "maria.lx" },
      { id: "6100000000000002", username: "tom_travels" },
      { id: "6100000000000003", username: "ana.porto" },
    ],
    comments: [] as { id: string; postId: string; followerId: string; text: string; at: number; privateReplies: number }[],
    chats: new Map<string, FakeChatLine[]>(),
    // What Creator Links sent through the API, newest first.
    sent: [] as { to: string; text: string; mid: string; at: number; error?: string }[],
    webhooks: [] as { what: string; result: string }[],
  };
  let next = 1;
  const id = (prefix: string) => `${prefix}${String(now()).slice(-8)}${String(next++).padStart(4, "0")}`;

  const follower = (followerId: string) => {
    const found = state.followers.find((f) => f.id === followerId);
    if (!found) throw new Error("No such follower.");
    return found;
  };
  const chat = (followerId: string) => {
    const lines = state.chats.get(followerId) ?? [];
    state.chats.set(followerId, lines);
    return lines;
  };

  // A signed webhook to Creator Links, as Instagram sends it.
  async function webhook(what: string, entry: Record<string, unknown>) {
    const body = JSON.stringify({ object: "instagram", entry: [{ id: account.instagramId, time: now(), ...entry }] });
    const signature = createHmac("sha256", fakeInstagramApp.appSecret).update(body).digest("hex");
    try {
      const response = await options.deliver(
        new Request(`${appUrl}/webhooks/instagram`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${signature}` },
          body,
        }),
      );
      state.webhooks.unshift({ what, result: String(response.status) });
    } catch (error) {
      state.webhooks.unshift({ what, result: error instanceof Error ? error.message : "failed" });
    }
  }

  async function messageWebhook(what: string, from: string, to: string, message: Record<string, unknown>, at: number) {
    await webhook(what, { messaging: [{ sender: { id: from }, recipient: { id: to }, timestamp: at, message }] });
  }

  // What followers do. Each answers the id Instagram gives it.
  const act = {
    async comment(followerId: string, postId: string, text: string) {
      const who = follower(followerId);
      const commentId = id("17850");
      state.comments.push({ id: commentId, postId, followerId, text, at: now(), privateReplies: 0 });
      await webhook("comment", {
        changes: [
          {
            field: "comments",
            value: { id: commentId, from: { id: who.id, username: who.username }, text, media: { id: postId, media_product_type: "FEED" } },
          },
        ],
      });
      return commentId;
    },
    async message(followerId: string, text: string) {
      follower(followerId);
      const mid = id("aWdfZAG1");
      chat(followerId).push({ mid, from: "follower", text, at: now(), byApp: false });
      await messageWebhook("message", followerId, account.instagramId, { mid, text }, now());
      return mid;
    },
    async storyReply(followerId: string, storyId: string, text: string) {
      follower(followerId);
      const story = state.stories.find((s) => s.id === storyId);
      if (!story) throw new Error("No such story.");
      const mid = id("aWdfZAG1");
      chat(followerId).push({ mid, from: "follower", text: `Replied to a story: ${text}`, at: now(), byApp: false });
      await messageWebhook(
        "story reply",
        followerId,
        account.instagramId,
        { mid, text, reply_to: { story: { url: `${selfUrl}/pictures/${story.id}.png`, id: story.id } } },
        now(),
      );
      return mid;
    },
    async share(followerId: string, postId: string, text: string) {
      follower(followerId);
      const post = state.posts.find((p) => p.id === postId);
      if (!post) throw new Error("No such post.");
      const mid = id("aWdfZAG1");
      const reel = post.kind === "VIDEO";
      chat(followerId).push({ mid, from: "follower", text: `Shared ${reel ? "a Reel" : "a post"}: ${post.caption}`, at: now(), byApp: false });
      const attachment = reel
        ? { type: "ig_reel", payload: { reel_video_id: post.id, title: post.caption, url: `${selfUrl}/pictures/${post.id}.png` } }
        : { type: "ig_post", payload: { ig_post_media_id: post.id, title: post.caption, url: `${selfUrl}/pictures/${post.id}.png` } };
      await messageWebhook("share", followerId, account.instagramId, { mid, attachments: [attachment] }, now());
      if (text.trim()) await act.message(followerId, text);
      return mid;
    },
    // The creator answers in the Instagram app themselves: an echo that isn't the assistant's.
    async creatorReply(followerId: string, text: string) {
      follower(followerId);
      const mid = id("aWdfZAG1");
      chat(followerId).push({ mid, from: "creator", text, at: now(), byApp: false });
      await messageWebhook("creator's own reply", account.instagramId, followerId, { mid, text, is_echo: true }, now());
      return mid;
    },
    // The creator removes Creator Links in Instagram's settings and asks for
    // their data to be deleted: Meta's two callbacks.
    async removeApp() {
      state.approved = false;
      state.tokens.clear();
      const answers: string[] = [];
      for (const path of ["deauthorize", "data-deletion"]) {
        const response = await options.deliver(
          new Request(`${appUrl}/webhooks/instagram/${path}`, {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ signed_request: signedRequest(account.appUserId) }),
          }),
        );
        const text = await response.text();
        state.webhooks.unshift({ what: path, result: `${response.status} ${text}` });
        answers.push(text);
      }
      return answers;
    },
  };

  function signedRequest(userId: string) {
    const payload = Buffer.from(
      JSON.stringify({ algorithm: "HMAC-SHA256", expires: Math.floor(now() / 1000) + 3600, issued_at: Math.floor(now() / 1000), user_id: userId }),
    ).toString("base64url");
    const signature = createHmac("sha256", fakeInstagramApp.appSecret).update(payload).digest("base64url");
    return `${signature}.${payload}`;
  }

  function mediaJson(post: FakePost) {
    const picture = `${selfUrl}/pictures/${post.id}.png`;
    return {
      id: post.id,
      caption: post.caption,
      media_type: post.kind,
      media_product_type: post.kind === "VIDEO" ? "REELS" : "FEED",
      ...(post.kind === "VIDEO" ? { thumbnail_url: picture } : { media_url: picture }),
      permalink: `${selfUrl}/p/${post.id}`,
      timestamp: new Date(post.postedAt).toISOString().replace(/\.\d{3}Z$/, "+0000"),
    };
  }

  // The token in the query or the Authorization header, if it's live.
  function tokenOf(request: Request, url: URL): string | null {
    const token = url.searchParams.get("access_token") ?? request.headers.get("authorization")?.replace(/^Bearer /, "") ?? null;
    const known = token ? state.tokens.get(token) : undefined;
    return token && known && known.expiresAt > now() ? token : null;
  }

  function longLived() {
    const token = `IGAA${randomBytes(18).toString("base64url")}`;
    state.tokens.set(token, { issuedAt: now(), expiresAt: now() + 60 * day });
    return { access_token: token, token_type: "bearer", expires_in: 60 * 24 * 60 * 60 };
  }

  const graphError = (message: string, code: number, subcode?: number, status = 400) =>
    Response.json({ error: { message, type: "OAuthException", code, ...(subcode ? { error_subcode: subcode } : {}), fbtrace_id: "Fake" } }, { status });

  async function api(request: Request, url: URL): Promise<Response> {
    const route = `${request.method} ${url.pathname}`;
    if (route === "POST /oauth/access_token") {
      const form = await request.formData();
      const code = String(form.get("code") ?? "");
      const found = state.codes.get(code);
      if (
        form.get("client_id") !== fakeInstagramApp.appId ||
        form.get("client_secret") !== fakeInstagramApp.appSecret ||
        form.get("grant_type") !== "authorization_code" ||
        !found ||
        found.used ||
        found.redirectUri !== form.get("redirect_uri") ||
        now() - found.at > hour
      ) {
        return Response.json({ error_type: "OAuthException", code: 400, error_message: "Matching code was not found or was already used" }, { status: 400 });
      }
      found.used = true;
      const token = `IGQ${randomBytes(18).toString("base64url")}`;
      state.shortTokens.set(token, now());
      return Response.json({
        data: [
          {
            access_token: token,
            user_id: account.appUserId,
            permissions: "instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments",
          },
        ],
      });
    }
    if (route === "GET /access_token") {
      const short = url.searchParams.get("access_token") ?? "";
      const at = state.shortTokens.get(short);
      if (url.searchParams.get("grant_type") !== "ig_exchange_token" || url.searchParams.get("client_secret") !== fakeInstagramApp.appSecret || at === undefined || now() - at > hour) {
        return graphError("Invalid OAuth access token.", 190);
      }
      state.shortTokens.delete(short);
      return Response.json(longLived());
    }
    if (route === "GET /refresh_access_token") {
      const token = url.searchParams.get("access_token") ?? "";
      const known = state.tokens.get(token);
      if (url.searchParams.get("grant_type") !== "ig_refresh_token" || !known || known.expiresAt <= now()) return graphError("Invalid OAuth access token.", 190);
      if (now() - known.issuedAt < day) return graphError("The token is too new to refresh.", 100);
      state.tokens.delete(token);
      return Response.json(longLived());
    }

    const graph = new RegExp(`^(GET|POST) /${graphVersion.replace(".", "\\.")}/(.+)$`).exec(route);
    if (!graph) return graphError("Unknown path.", 100, undefined, 404);
    const token = tokenOf(request, url);
    if (!token) return graphError("Invalid OAuth access token.", 190, undefined, 401);
    const [, method, path] = graph;
    if (method === "GET" && path === "me") {
      return Response.json({ data: [{ id: account.appUserId, user_id: account.instagramId, username: account.username, account_type: "Media_Creator" }] });
    }
    if (method === "POST" && path === "me/subscribed_apps") {
      state.subscribedFields = (url.searchParams.get("subscribed_fields") ?? "").split(",").filter(Boolean);
      return Response.json({ success: true });
    }
    if (method === "GET" && path === "me/media") {
      return Response.json({ data: [...state.posts].sort((a, b) => b.postedAt - a.postedAt).map(mediaJson), paging: { cursors: { before: "a", after: "b" } } });
    }
    if (method === "POST" && path === "me/messages") {
      const body = (await request.json()) as { recipient?: { id?: string; comment_id?: string }; message?: { text?: string } };
      const text = body.message?.text ?? "";
      if (!text || Buffer.byteLength(text) > 1000) return graphError("Invalid message data.", 100, 2534015);
      if (state.messagesOff) return graphError("Access to messages is off for this account.", 200, 2534041, 403);
      let followerId: string;
      if (body.recipient?.comment_id) {
        const comment = state.comments.find((c) => c.id === body.recipient?.comment_id);
        if (!comment || comment.privateReplies > 0 || now() - comment.at > 7 * day) {
          return graphError("The comment is invalid for a private reply.", 100, 2534025);
        }
        comment.privateReplies++;
        followerId = comment.followerId;
      } else {
        followerId = body.recipient?.id ?? "";
        const lastFromFollower = chat(followerId).filter((line) => line.from === "follower").at(-1);
        if (!state.followers.some((f) => f.id === followerId)) return graphError("No matching Instagram user.", 100, 2534014);
        if (!lastFromFollower || now() - lastFromFollower.at > day) {
          return graphError("This message is sent outside of allowed window.", 10, 2534022);
        }
      }
      const mid = id("aWdfZAG1");
      chat(followerId).push({ mid, from: "creator", text, at: now(), byApp: true });
      state.sent.unshift({ to: followerId, text, mid, at: now() });
      // Instagram echoes every message the account sends, the app's too.
      await messageWebhook("echo of the app's message", account.instagramId, followerId, { mid, text, is_echo: true }, now());
      return Response.json({ recipient_id: followerId, message_id: mid });
    }
    const post = state.posts.find((p) => p.id === path);
    if (method === "GET" && post) return Response.json(mediaJson(post));
    // A follower's profile, only once they messaged the account.
    const who = state.followers.find((f) => f.id === path);
    if (method === "GET" && who && chat(who.id).some((line) => line.from === "follower")) {
      return Response.json({ id: who.id, username: who.username });
    }
    if (who) return graphError("User consent is required to access user profile.", 230);
    return graphError("Unsupported get request. Object does not exist or cannot be loaded.", 100, 33);
  }

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;
    try {
      if (
        route === "POST /oauth/access_token" ||
        route === "GET /access_token" ||
        route === "GET /refresh_access_token" ||
        url.pathname.startsWith(`/${graphVersion}/`)
      ) {
        return await api(request, url);
      }
      if (route === "GET /oauth/authorize") return html(approvalPage(url));
      const picture = /^GET \/pictures\/(\d+)\.png$/.exec(route);
      if (picture) {
        const story = state.stories.find((s) => s.id === picture[1]);
        const post = state.posts.find((p) => p.id === picture[1]);
        if (!story && !post) return new Response("Not found", { status: 404 });
        const png = story ? pretendPicture(story.shows, story.colour) : pretendPicture(post?.caption ?? "", post?.colour);
        return new Response(new Uint8Array(png), { headers: { "content-type": "image/png", "cache-control": "no-store" } });
      }
      if (route === "GET /") return html(followerPage(url));
      const form = request.method === "POST" ? await request.formData() : null;
      const field = (name: string) => String(form?.get(name) ?? "").trim();
      if (route === "POST /oauth/authorize") {
        const redirectUri = field("redirect_uri");
        const back = new URL(redirectUri);
        if (field("choice") === "allow") {
          const code = randomBytes(24).toString("base64url");
          state.codes.set(code, { redirectUri, used: false, at: now() });
          state.approved = true;
          back.searchParams.set("code", code);
        } else {
          back.searchParams.set("error", "access_denied");
          back.searchParams.set("error_reason", "user_denied");
          back.searchParams.set("error_description", "The user denied your request");
        }
        if (field("state")) back.searchParams.set("state", field("state"));
        // Instagram adds #_ to the address it sends people back to.
        return new Response(null, { status: 302, headers: { location: `${back.toString()}#_` } });
      }
      const as = field("follower");
      if (route === "POST /act/comment") await act.comment(as, field("post"), field("text"));
      else if (route === "POST /act/message") await act.message(as, field("text"));
      else if (route === "POST /act/story-reply") await act.storyReply(as, field("story"), field("text"));
      else if (route === "POST /act/share") await act.share(as, field("post"), field("text"));
      else if (route === "POST /act/creator-reply") await act.creatorReply(as, field("text"));
      else if (route === "POST /act/messages-off") state.messagesOff = !state.messagesOff;
      else if (route === "POST /act/remove-app") await act.removeApp();
      else return new Response("Not found", { status: 404 });
      return new Response(null, { status: 303, headers: { location: `/?follower=${encodeURIComponent(as)}` } });
    } catch (error) {
      const text = error instanceof Error ? error.message : "Something went wrong.";
      return html(page(`<p>${escape(text)}</p><p><a href="/">Back</a></p>`), 400);
    }
  }

  function approvalPage(url: URL) {
    const params = url.searchParams;
    const bad = params.get("client_id") !== fakeInstagramApp.appId || !params.get("redirect_uri") || params.get("response_type") !== "code";
    if (bad) return page(`<p>This sign-in link isn't right: check the app id and the address to come back to.</p>`);
    const scopes = (params.get("scope") ?? "").split(/[ ,]/).filter(Boolean);
    const hidden = ["redirect_uri", "state"].map((name) => `<input type="hidden" name="${name}" value="${escape(params.get(name) ?? "")}">`).join("");
    return page(`
      <section class="card">
        <p><strong>Creator Links</strong> would like to:</p>
        <ul>${scopes.map((scope) => `<li>${escape(scopeLabels[scope] ?? scope)}</li>`).join("")}</ul>
        <p class="note">Signed in as @${account.username}. You can remove Creator Links in Settings at any time.</p>
        <form method="post" action="/oauth/authorize" class="buttons">${hidden}
          <button name="choice" value="cancel">Cancel</button>
          <button name="choice" value="allow" class="primary">Allow</button>
        </form>
      </section>`);
  }

  function followerPage(url: URL) {
    const as = state.followers.find((f) => f.id === url.searchParams.get("follower")) ?? state.followers[0];
    const followerOptions = state.followers
      .map((f) => `<option value="${f.id}"${f.id === as.id ? " selected" : ""}>@${escape(f.username)}</option>`)
      .join("");
    const postOptions = state.posts.map((p) => `<option value="${p.id}">${escape(p.caption.slice(0, 60))}</option>`).join("");
    const storyOptions = state.stories.map((s) => `<option value="${s.id}">${escape(s.shows)}</option>`).join("");
    const lines = (state.chats.get(as.id) ?? [])
      .map(
        (line) =>
          `<li class="${line.from}"><span class="who">${line.from === "follower" ? `@${escape(as.username)}` : `@${account.username}${line.byApp ? " (sent by Creator Links)" : ""}`}</span>${escape(line.text)}</li>`,
      )
      .join("");
    const comments = state.comments
      .filter((c) => c.followerId === as.id)
      .map((c) => `<li>On "${escape(state.posts.find((p) => p.id === c.postId)?.caption.slice(0, 40) ?? "")}…": ${escape(c.text)}${c.privateReplies ? " · got a private reply" : ""}</li>`)
      .join("");
    const sentRows = state.webhooks.slice(0, 8).map((w) => `<li>${escape(w.what)}: ${escape(w.result)}</li>`).join("");
    return page(`
      <form method="get" action="/" class="who-am-i"><label>Acting as <select name="follower" onchange="this.form.submit()">${followerOptions}</select></label></form>
      <h2>Chat with @${account.username}</h2>
      ${lines ? `<ul class="chat">${lines}</ul>` : `<p class="note">No messages yet.</p>`}
      <div class="grid">
        <form method="post" action="/act/message" class="card"><h3>Send a message</h3>
          <input type="hidden" name="follower" value="${as.id}">
          <textarea name="text" rows="2" required>omg where did you stay in Lisbon?? is breakfast included?</textarea>
          <button class="primary">Send</button></form>
        <form method="post" action="/act/comment" class="card"><h3>Comment on a post</h3>
          <input type="hidden" name="follower" value="${as.id}">
          <select name="post">${postOptions}</select>
          <textarea name="text" rows="2" required>where is this?? 😍</textarea>
          <button class="primary">Comment</button></form>
        <form method="post" action="/act/story-reply" class="card"><h3>Reply to a story</h3>
          <input type="hidden" name="follower" value="${as.id}">
          <select name="story">${storyOptions}</select>
          <textarea name="text" rows="2" required>can I bring my dog?</textarea>
          <button class="primary">Reply</button></form>
        <form method="post" action="/act/share" class="card"><h3>Share a post or Reel</h3>
          <input type="hidden" name="follower" value="${as.id}">
          <select name="post">${postOptions}</select>
          <textarea name="text" rows="2">is there a pool?</textarea>
          <button class="primary">Share</button></form>
      </div>
      ${comments ? `<h2>Your comments</h2><ul>${comments}</ul>` : ""}
      <h2>As the creator</h2>
      <form method="post" action="/act/creator-reply" class="card">
        <input type="hidden" name="follower" value="${as.id}">
        <label>Answer @${escape(as.username)} yourself in the Instagram app <textarea name="text" rows="2" required>Hey! I'll send you the details later 💛</textarea></label>
        <button>Send as @${account.username}</button></form>
      <div class="buttons">
        <form method="post" action="/act/messages-off"><input type="hidden" name="follower" value="${as.id}"><button>${state.messagesOff ? "Allow access to messages again" : "Turn off access to messages"}</button></form>
        <form method="post" action="/act/remove-app"><input type="hidden" name="follower" value="${as.id}"><button>Remove Creator Links and delete its data</button></form>
      </div>
      <p class="note">Connected: ${state.approved ? `yes, subscribed to ${escape(state.subscribedFields.join(", ") || "nothing")}` : "no"} · Webhooks go to ${escape(appUrl)}/webhooks/instagram</p>
      ${sentRows ? `<h2>Webhooks sent</h2><ul class="note">${sentRows}</ul>` : ""}`);
  }

  return { handle, state, account, act, signedRequest };
}

const scopeLabels: Record<string, string> = {
  instagram_business_basic: "See your profile and posts",
  instagram_business_manage_messages: "Read and answer your messages",
  instagram_business_manage_comments: "Read your comments and answer them privately",
};

function html(body: string, status = 200) {
  return new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });
}

function page(body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pretend Instagram</title><style>
body { font-family: system-ui, sans-serif; max-width: 760px; margin: 0 auto; padding: 16px; line-height: 1.45; color: #1d1d1f; }
h1 { font-size: 1.3rem; margin: 0 0 12px; } h2 { font-size: 1.05rem; margin: 24px 0 8px; } h3 { font-size: 0.95rem; margin: 0; }
.card { display: grid; gap: 8px; padding: 12px; border: 1px solid #e2e2e5; border-radius: 10px; margin: 0 0 12px; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
textarea, select, input, button { font: inherit; padding: 8px 10px; border: 1px solid #d0d0d5; border-radius: 8px; box-sizing: border-box; width: 100%; }
button { cursor: pointer; background: #fff; } .primary { background: #0095f6; border-color: #0095f6; color: #fff; font-weight: 600; }
.buttons { display: flex; flex-wrap: wrap; gap: 8px; } .buttons button { width: auto; } .buttons form { margin: 0; }
.note { color: #6e6e73; font-size: 0.85rem; } .who-am-i select { width: auto; }
.chat { list-style: none; padding: 0; display: grid; gap: 8px; }
.chat li { max-width: 85%; padding: 8px 12px; border-radius: 16px; white-space: pre-wrap; overflow-wrap: anywhere; }
.chat .follower { background: #efefef; justify-self: start; } .chat .creator { background: #3797f0; color: #fff; justify-self: end; }
.chat .who { display: block; font-size: 0.75rem; opacity: 0.75; } .chat .creator a { color: #fff; }
</style></head><body><h1>Pretend Instagram</h1>${body}</body></html>`;
}

function escape(text: string) {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

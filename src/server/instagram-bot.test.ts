import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { type Db, openEmbeddedDb } from "@/db";
import { instagramAccounts, instagramMessages, instagramPosts } from "@/db/schema";
import { fakeAssistant } from "@/dev/fake-assistant";
import { createFakeInstagram, fakeInstagramApp } from "@/dev/fake-instagram";
import type { FactSheet } from "@/lib/hotel-facts/fact-sheet";
import { createInstagramApi } from "@/lib/instagram/api";
import { createCreator } from "./creators";
import { addFact, getFactSheet, setPlace } from "./hotel-facts";
import { createHotel } from "./hotels";
import {
  deleteOldTexts,
  finishInstagramConnect,
  listPostsWithNumbers,
  listQuestions,
  refreshInstagramTokens,
  setAssistantOn,
  setPostHotel,
  startInstagramConnect,
} from "./instagram";
import { type BotDeps, botRules, hasWebAddress, whichHotelQuestion } from "./instagram-bot";
import { receiveDataDeletion, receiveDeauthorize, receiveWebhook } from "./instagram-webhook";
import { addCreatorToHotel, followLink } from "./links";

// The creator's Instagram assistant, end to end: the pretend Instagram sends
// signed webhooks to the webhook's code, the pretend AI answers, and the
// pretend Instagram records what Creator Links sent.

const baseUrl = "https://go.creator-links.test";
const instagramUrl = "https://instagram.test";
const hour = 60 * 60 * 1000;
const day = 24 * hour;

let db: Db;
let clock: number;
let fake: ReturnType<typeof createFakeInstagram>;
let ai: ReturnType<typeof fakeAssistant>;
let deps: BotDeps;
let pending: Promise<void>[];
let saraId: string;
let almaId: string;
let azulId: string;
const sheets = new Map<string, FactSheet>();

const sheet = (hotelId: string, town: string, facts: [FactSheet["facts"][number]["topic"], string][]): FactSheet => ({
  hotelId,
  town,
  country: "Portugal",
  facts: facts.map(([topic, text]) => ({ topic, text, sourceUrl: "https://hotel.example/", fixedByHotel: false })),
  readAt: new Date(clock),
});

async function hotel(name: string) {
  return createHotel(db, {
    name,
    bookingSystem: "other",
    bookingPageUrl: `https://${name.toLowerCase().replace(/ /g, "")}.example/book?promo={code}`,
    discountPercent: 10,
    commissionBps: 1000,
    perk: "A welcome drink",
  });
}

beforeEach(async () => {
  db = await openEmbeddedDb("memory://");
  clock = Date.parse("2026-11-30T12:00:00Z");
  pending = [];
  sheets.clear();
  ai = fakeAssistant();
  const instagram = createInstagramApi({
    appId: fakeInstagramApp.appId,
    appSecret: fakeInstagramApp.appSecret,
    metaAppSecret: null,
    webhookVerifyToken: fakeInstagramApp.verifyToken,
    loginUrl: instagramUrl,
    apiUrl: instagramUrl,
    graphUrl: instagramUrl,
    fetch: async (url, init) => fake.handle(new Request(url, init)),
    now: () => clock,
  });
  deps = { instagram, assistant: ai.assistant, facts: async (_db, id) => sheets.get(id) ?? null, baseUrl, now: () => new Date(clock) };
  fake = createFakeInstagram({
    appUrl: baseUrl,
    selfUrl: instagramUrl,
    now: () => clock,
    deliver: async (request) => {
      const path = new URL(request.url).pathname;
      if (path === "/webhooks/instagram/deauthorize") return receiveDeauthorize(db, request, instagram);
      if (path === "/webhooks/instagram/data-deletion") return receiveDataDeletion(db, request, instagram, baseUrl);
      return receiveWebhook(db, request, { instagram, bot: deps, later: (work) => void pending.push(work()) });
    },
  });

  const alma = await hotel("Hotel Alma");
  const azul = await hotel("Casa Azul");
  almaId = alma.id;
  azulId = azul.id;
  sheets.set(alma.id, sheet(alma.id, "Lisbon", [
    ["location", "In Alfama, a 5-minute walk from the river."],
    ["breakfast", "Breakfast is included, served until 11."],
    ["pets", "Dogs are welcome for €20 a night."],
  ]));
  sheets.set(azul.id, sheet(azul.id, "Porto", [["breakfast", "Breakfast costs €15 a person."]]));
  saraId = (await createCreator(db, { name: "Sara", handle: "sara", email: "sara@example.com" })).id;
  await addCreatorToHotel(db, { hotelId: alma.id, creatorId: saraId, slug: "sara-alma", code: "SARA10" });
  await addCreatorToHotel(db, { hotelId: azul.id, creatorId: saraId, slug: "sara-azul", code: "SARAZUL10" });
  await connect(saraId);
  await setAssistantOn(db, saraId, true);
});

// The creator signs in with the pretend Instagram and allows Creator Links.
async function connect(creatorId: string) {
  const redirectUri = `${baseUrl}/creator/instagram/connected`;
  const authorize = new URL(await startInstagramConnect(db, deps.instagram, { creatorId, redirectUri }, new Date(clock)));
  const approval = await fake.handle(new Request(authorize));
  expect(await approval.text()).toContain("Read and answer your messages");
  const allowed = await fake.handle(
    new Request(`${instagramUrl}/oauth/authorize`, {
      method: "POST",
      body: new URLSearchParams({ choice: "allow", redirect_uri: redirectUri, state: authorize.searchParams.get("state") ?? "" }),
    }),
  );
  const back = new URL(allowed.headers.get("location") ?? "");
  await finishInstagramConnect(
    db,
    deps.instagram,
    { creatorId, state: back.searchParams.get("state") ?? "", code: `${back.searchParams.get("code")}${back.hash}`, redirectUri },
    new Date(clock),
  );
}

// Waits for the work the webhooks left for after their answer.
async function settle() {
  while (pending.length > 0) await Promise.all(pending.splice(0));
}

const [maria, tom, ana] = ["6100000000000001", "6100000000000002", "6100000000000003"];
const almaPost = "18000000000000001";
const azulPost = "18000000000000002";
const shirtPost = "18000000000000004";

// What Creator Links sent the follower, oldest first.
const sentTo = (followerId: string) =>
  fake.state.sent.filter((message) => message.to === followerId).map((m) => m.text).reverse();
const messages = () => db.select().from(instagramMessages).orderBy(instagramMessages.sentAt);
const kept = async (externalId: string) =>
  (await db.select().from(instagramMessages).where(eq(instagramMessages.externalId, externalId)))[0];

// A webhook body signed as the pretend Instagram signs it, for times and
// shapes its follower page doesn't make.
function signed(body: unknown, secret = fakeInstagramApp.appSecret) {
  const raw = JSON.stringify(body);
  return new Request(`${baseUrl}/webhooks/instagram`, {
    method: "POST",
    headers: { "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}` },
    body: raw,
  });
}
const messageBody = (from: string, mid: string, text: string, at = clock) => ({
  object: "instagram",
  entry: [{ id: fake.account.instagramId, time: clock, messaging: [{ sender: { id: from }, recipient: { id: fake.account.instagramId }, timestamp: at, message: { mid, text } }] }],
});
// What the pretend Instagram knows when a follower wrote outside its page.
const followerWrote = (followerId: string, at = clock) =>
  fake.state.chats.set(followerId, [{ mid: `m-${at}`, from: "follower", text: "…", at, byApp: false }]);
const webhook = (request: Request) =>
  receiveWebhook(db, request, { instagram: deps.instagram, bot: deps, later: (work) => void pending.push(work()) });

describe("the webhook", () => {
  it("refuses a body with a wrong signature, and keeps nothing", async () => {
    const response = await webhook(signed(messageBody(maria, "m-1", "where is Hotel Alma?"), "not-the-secret"));
    expect(response.status).toBe(401);
    const unsigned = await webhook(new Request(`${baseUrl}/webhooks/instagram`, { method: "POST", body: "{}" }));
    expect(unsigned.status).toBe(401);
    expect(await messages()).toEqual([]);
  });

  it("answers 200 before the assistant works, and takes a message that arrives twice once", async () => {
    const body = messageBody(maria, "m-dup", "where did you stay in Lisbon?");
    followerWrote(maria);
    const first = await webhook(signed(body));
    expect(first.status).toBe(200);
    expect(await first.text()).toBe("EVENT_RECEIVED");
    // Kept, not answered yet: that happens after the answer.
    expect((await kept("m-dup")).outcome).toBe("waiting");
    expect(sentTo(maria)).toEqual([]);
    await webhook(signed(body));
    await settle();
    expect((await messages()).length).toBe(1);
    expect(sentTo(maria)).toHaveLength(1);
  });
});

describe("working out the hotel", () => {
  it("reads a comment's post, answers privately with our link and label, and remembers the post's hotel", async () => {
    const commentId = await fake.act.comment(maria, almaPost, "omg where is this?? is breakfast included?");
    await settle();
    const [reply] = sentTo(maria);
    expect(reply).toMatch(/^That's Hotel Alma in Lisbon\./);
    expect(reply).toContain("Breakfast is included, served until 11.");
    const tag = (await kept(commentId)).clickTag;
    expect(reply).toContain(`\n\n${baseUrl}/sara-alma?a=${tag}\n\nAutomatic answer from Sara's assistant`);
    // One private reply to the comment.
    expect(fake.state.comments[0].privateReplies).toBe(1);
    const [post] = await db.select().from(instagramPosts).where(eq(instagramPosts.id, almaPost));
    expect(post).toMatchObject({ hotelId: almaId, hotelSetBy: "assistant" });
  });

  it("keeps the creator's fix for a post", async () => {
    await fake.act.comment(maria, shirtPost, "love this, which hotel?");
    await settle();
    expect(sentTo(maria)[0]).toMatch(/^Do you mean/);
    await setPostHotel(db, saraId, shirtPost, azulId);
    await fake.act.comment(tom, shirtPost, "is breakfast included?");
    await settle();
    expect(sentTo(tom)[0]).toContain("Breakfast costs €15 a person.");
    expect(sentTo(tom)[0]).toContain("/sara-azul?a=");
    const [post] = await db.select().from(instagramPosts).where(eq(instagramPosts.id, shirtPost));
    expect(post).toMatchObject({ hotelId: azulId, hotelSetBy: "creator" });
  });

  it("looks at a story's picture", async () => {
    await fake.act.storyReply(maria, "17900000000000001", "can I bring my dog?");
    await settle();
    expect(sentTo(maria)[0]).toContain("Dogs are welcome for €20 a night.");
    const asked = ai.state.asked.find((call) => call.kind === "whichHotel");
    expect(asked?.kind === "whichHotel" && asked.input.post?.picture?.mediaType).toBe("image/png");
  });

  it("uses the creator's posts from the same days when the story's picture names no hotel", async () => {
    await fake.act.storyReply(maria, "17900000000000002", "is breakfast included?");
    await settle();
    const asked = ai.state.asked.find((call) => call.kind === "whichHotel");
    expect(asked?.kind === "whichHotel" && asked.input.nearbyPosts.map((post) => post.caption)).toContain(
      fake.state.posts[0].caption,
    );
    expect(sentTo(maria)[0]).toContain("Hotel Alma");
  });

  it("reads a shared post, and takes a question sent right after it as about that post", async () => {
    await fake.act.share(maria, azulPost, "is breakfast included?");
    await settle();
    const [share, question] = await messages();
    expect(share).toMatchObject({ kind: "share", outcome: "noted", postId: azulPost });
    expect(question).toMatchObject({ kind: "message", outcome: "answered", hotelId: azulId, followerName: "maria.lx" });
    expect(sentTo(maria)).toHaveLength(1);
  });

  it("compares a plain message with the creator's hotels and their towns", async () => {
    await fake.act.message(maria, "where did you stay in Porto? is breakfast included?");
    await settle();
    expect(sentTo(maria)[0]).toMatch(/^That's Casa Azul in Porto\. Breakfast costs €15 a person\./);
  });

  it("asks once which hotel, then answers the first question", async () => {
    await fake.act.message(maria, "is breakfast included?");
    await settle();
    expect(sentTo(maria)).toEqual([
      "Do you mean Casa Azul in Porto or Hotel Alma in Lisbon?\n\nAutomatic answer from Sara's assistant",
    ]);
    await fake.act.message(maria, "the one in Porto");
    await settle();
    expect(sentTo(maria)[1]).toContain("Breakfast costs €15 a person.");
    expect((await messages()).map((m) => m.outcome)).toEqual(["asked", "answered"]);

    // Asked once: a reply that still doesn't say which goes to the creator.
    await fake.act.message(tom, "is breakfast included?");
    await settle();
    await fake.act.message(tom, "not sure, the nice one");
    await settle();
    expect(sentTo(tom)).toHaveLength(1);
    expect((await messages()).at(-1)).toMatchObject({ outcome: "left", note: "The follower's reply didn't say which hotel." });
  });

  it("asks which trip when the creator has more than 3 hotels", async () => {
    for (const name of ["Hotel Sol", "Quinta Verde"]) {
      const extra = await hotel(name);
      await addCreatorToHotel(db, { hotelId: extra.id, creatorId: saraId, slug: `sara-${extra.id.slice(0, 6)}`, code: `S${extra.id.slice(0, 6).toUpperCase()}` });
    }
    await fake.act.message(maria, "is breakfast included?");
    await settle();
    expect(sentTo(maria)[0]).toBe("Which trip do you mean?\n\nAutomatic answer from Sara's assistant");
  });

  it("counts only the creator's own hotels, whatever the AI says", async () => {
    const other = await hotel("Hotel Elsewhere");
    ai.assistant.whichHotel = async () => ({ aboutAPlaceToStay: true, hotelIds: [other.id], sure: true, language: "en" });
    await fake.act.message(maria, "Hotel Elsewhere, is breakfast included?");
    await settle();
    expect(sentTo(maria)[0]).toMatch(/^Do you mean Casa Azul in Porto or Hotel Alma in Lisbon\?/);
  });

  it("answers from the hotel's own fact sheet, as the hotel fixed it", async () => {
    deps.facts = getFactSheet;
    await setPlace(db, azulId, { town: "Porto", country: "Portugal" });
    await setPlace(db, almaId, { town: "Lisbon", country: "Portugal" });
    await addFact(db, almaId, { topic: "pets", text: "Small dogs stay free." });
    await fake.act.message(maria, "can I bring my dog to your hotel in Lisbon?");
    await settle();
    expect(sentTo(maria)[0]).toMatch(/^That's Hotel Alma in Lisbon\. Small dogs stay free\./);
  });

  it("words the question in the follower's language where it can", () => {
    const hotels = [
      { id: "1", name: "Hotel Alma", town: "Lisbon", country: null },
      { id: "2", name: "Casa Azul", town: "Porto", country: null },
      { id: "3", name: "Hotel Sol", town: null, country: null },
    ];
    expect(whichHotelQuestion(hotels, "pt")).toBe("Referes-te a Hotel Alma em Lisbon, Casa Azul em Porto ou Hotel Sol?");
    expect(whichHotelQuestion(hotels.slice(0, 1), "xx")).toBe("Do you mean Hotel Alma in Lisbon?");
  });
});

describe("sending nothing", () => {
  it("leaves a message that isn't about a hotel for the creator", async () => {
    await fake.act.message(maria, "love your shirt!! who made it?");
    await settle();
    expect(sentTo(maria)).toEqual([]);
    expect((await messages())[0]).toMatchObject({ outcome: "left", note: "It isn't about one of your hotels." });
  });

  it("leaves a question the facts don't answer, with the AI's reason", async () => {
    await fake.act.comment(maria, almaPost, "is there a pool?");
    await settle();
    expect(sentTo(maria)).toEqual([]);
    expect((await messages())[0]).toMatchObject({ outcome: "left", hotelId: almaId, note: "The facts don't say anything about pool spa." });
  });

  it("never sends an answer in which the AI wrote a link", async () => {
    ai.state.answers.set("is breakfast included in Lisbon?", { answer: "Yes! Book at www.hotelalma.pt for less.", sure: true, why: null });
    await fake.act.message(maria, "is breakfast included in Lisbon?");
    await settle();
    expect(sentTo(maria)).toEqual([]);
    expect((await messages())[0].note).toBe("The assistant's answer had a web address in it.");
    expect(hasWebAddress("Breakfast is from 7.30 to 10.30, about 2.5km from the beach.")).toBe(false);
    expect(hasWebAddress("See https://x.example")).toBe(true);
  });

  it("sends nothing while the assistant is off, and keeps nothing", async () => {
    await setAssistantOn(db, saraId, false);
    await fake.act.message(maria, "where did you stay in Lisbon?");
    await settle();
    expect(sentTo(maria)).toEqual([]);
    expect(await messages()).toEqual([]);
  });

  it("sends nothing without an AI, and says why on the creator's list", async () => {
    deps.assistant = null;
    await fake.act.message(maria, "where did you stay in Lisbon?");
    await settle();
    expect(sentTo(maria)).toEqual([]);
    expect((await listQuestions(db, saraId)).left[0].note).toBe(
      "The assistant can't answer yet: the AI isn't set up on Creator Links.",
    );
  });

  it("leaves it for the creator when the AI is down", async () => {
    ai.state.down = true;
    await fake.act.message(maria, "where did you stay in Lisbon?");
    await settle();
    expect(sentTo(maria)).toEqual([]);
    expect((await messages())[0].note).toBe("The assistant couldn't help: The AI answered with error 529.");
  });
});

describe("the limits", () => {
  it("answers each follower at most 3 times a day", async () => {
    for (const question of ["where in Lisbon?", "is breakfast included in Lisbon?", "dogs ok in Lisbon?", "where is breakfast in Lisbon?"]) {
      await fake.act.message(maria, question);
      await settle();
    }
    expect(sentTo(maria)).toHaveLength(botRules.answersPerFollowerPerDay);
    expect((await messages()).at(-1)?.note).toBe("The assistant already answered this follower 3 times today.");
    clock += day + 1;
    await fake.act.message(maria, "and is breakfast included in Lisbon?");
    await settle();
    expect(sentTo(maria)).toHaveLength(4);
  });

  it("answers a message only within 24 hours, and a comment only within 7 days", async () => {
    await webhook(signed(messageBody(maria, "m-late", "where did you stay in Lisbon?", clock - 25 * hour)));
    await settle();
    expect((await kept("m-late")).note).toBe("It came in too late: Instagram no longer lets anyone answer it.");
    const comment = (id: string, at: number) => ({
      object: "instagram",
      entry: [{ id: fake.account.instagramId, time: at, changes: [{ field: "comments", value: { id, from: { id: tom, username: "tom_travels" }, text: "where is this?", media: { id: almaPost }, timestamp: at } }] }],
    });
    for (const [id, at] of [["c-old", clock - 8 * day], ["c-fresh", clock - 6 * day]] as const) {
      fake.state.comments.push({ id, postId: almaPost, followerId: tom, text: "where is this?", at, privateReplies: 0 });
      await webhook(signed(comment(id, at)));
    }
    await settle();
    expect((await kept("c-old")).note).toBe("It came in too late: Instagram no longer lets anyone answer it.");
    expect((await kept("c-fresh")).outcome).toBe("answered");
  });

  it("never answers the creator's own comments, and stays out of a chat the creator answered", async () => {
    await webhook(
      signed({
        object: "instagram",
        entry: [{ id: fake.account.instagramId, time: clock, changes: [{ field: "comments", value: { id: "c-own", from: { id: fake.account.instagramId, username: "sara.travels" }, text: "Hotel Alma, Lisbon!", media: { id: almaPost } } }] }],
      }),
    );
    await fake.act.message(ana, "hi Sara!");
    await fake.act.creatorReply(ana, "Hi Ana! 💛");
    await fake.act.message(ana, "where did you stay in Lisbon?");
    await settle();
    expect(await kept("c-own")).toBeUndefined();
    // Only the creator's own reply went to Ana; the assistant sent nothing.
    expect(sentTo(ana)).toEqual([]);
    expect((await messages()).at(-1)).toMatchObject({ outcome: "left", note: "You're answering this chat yourself." });
  });

  it("knows its own answers' echoes from the creator's replies", async () => {
    await fake.act.message(maria, "where did you stay in Lisbon?");
    await settle();
    await fake.act.message(maria, "and is breakfast included in Lisbon?");
    await settle();
    // The first answer's echo didn't make the assistant think the creator took over.
    expect(sentTo(maria)).toHaveLength(2);
  });

  it("only answers people who wrote first: it sends nothing on its own", async () => {
    await fake.act.message(maria, "where did you stay in Lisbon?");
    await settle();
    const sent = fake.state.sent.length;
    clock += 2 * day;
    await refreshInstagramTokens(db, deps.instagram, new Date(clock));
    await deleteOldTexts(db, new Date(clock));
    expect(fake.state.sent.length).toBe(sent);
  });
});

describe("numbers and the questions list", () => {
  it("counts questions, answers and clicks per post, and a click only for its own link", async () => {
    const commentId = await fake.act.comment(maria, almaPost, "where is this?");
    await fake.act.comment(tom, almaPost, "is there a pool?");
    await settle();
    const tag = (await kept(commentId)).clickTag ?? "";
    await followLink(db, "sara-alma", tag);
    await followLink(db, "sara-alma", tag);
    // The same tag on another link doesn't count.
    await followLink(db, "sara-azul", tag);
    const posts = await listPostsWithNumbers(db, saraId);
    expect(posts.find((post) => post.id === almaPost)).toMatchObject({ questions: 2, answers: 1, clicks: 2, hotelName: "Hotel Alma" });

    const { left, answered } = await listQuestions(db, saraId);
    expect(left.map((q) => q.text)).toEqual(["is there a pool?"]);
    expect(answered.map((q) => q.followerName)).toEqual(["maria.lx"]);
  });

  it("deletes followers' texts after 30 days and keeps the counts", async () => {
    await fake.act.comment(maria, almaPost, "where is this?");
    await settle();
    expect(await deleteOldTexts(db, new Date(clock + 29 * day))).toEqual({ messages: 0, conversations: 0 });
    expect(await deleteOldTexts(db, new Date(clock + 31 * day))).toMatchObject({ messages: 1 });
    const [message] = await messages();
    expect(message).toMatchObject({ text: null, answer: null, followerId: null, followerName: null, outcome: "answered" });
    expect((await listPostsWithNumbers(db, saraId)).find((post) => post.id === almaPost)).toMatchObject({ questions: 1, answers: 1 });
  });
});

describe("the connection", () => {
  it("keeps the token encrypted and renews it before it runs out", async () => {
    const [account] = await db.select().from(instagramAccounts);
    expect(account).toMatchObject({ username: "sara.travels", instagramId: fake.account.instagramId, appUserId: fake.account.appUserId });
    expect(account.token).not.toMatch(/^IGAA/);
    expect(fake.state.subscribedFields).toEqual(["messages", "comments"]);

    expect((await refreshInstagramTokens(db, deps.instagram, new Date(clock + 2 * day))).refreshed).toBe(0);
    clock += 31 * day;
    expect(await refreshInstagramTokens(db, deps.instagram, new Date(clock))).toEqual({ refreshed: 1, problems: [] });
    const [renewed] = await db.select().from(instagramAccounts);
    expect(renewed.tokenExpiresAt?.getTime()).toBeGreaterThan(clock + 59 * day);
    // The new token works.
    await fake.act.message(maria, "where did you stay in Lisbon?");
    await settle();
    expect(sentTo(maria)).toHaveLength(1);
  });

  it("deletes the account's data on Meta's data-deletion callback, and stops on deauthorize", async () => {
    await fake.act.comment(maria, almaPost, "where is this?");
    await settle();
    const [deauthorized, deletion] = await fake.act.removeApp();
    expect(deauthorized).toBe("Removed.");
    const { url, confirmation_code: code } = JSON.parse(deletion);
    expect(url).toBe(`${baseUrl}/privacy?deletion=${code}`);
    expect(code).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(await messages()).toEqual([]);
    expect(await db.select().from(instagramAccounts)).toEqual([]);
    expect(await db.select().from(instagramPosts)).toEqual([]);

    const forged = new Request(`${baseUrl}/webhooks/instagram/data-deletion`, {
      method: "POST",
      body: new URLSearchParams({ signed_request: `${"a".repeat(43)}.${Buffer.from('{"algorithm":"HMAC-SHA256","user_id":"1"}').toString("base64url")}` }),
    });
    expect((await receiveDataDeletion(db, forged, deps.instagram, baseUrl)).status).toBe(400);
  });

  it("tells the creator when Instagram's message access is off", async () => {
    fake.state.messagesOff = true;
    await fake.act.message(maria, "where did you stay in Lisbon?");
    await settle();
    expect((await messages())[0]).toMatchObject({ outcome: "left", answer: null });
    expect((await messages())[0].note).toContain("Allow access to messages");
  });
});

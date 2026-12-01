import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { type Db, openEmbeddedDb } from "@/db";
import { instagramAccounts, instagramMessages } from "@/db/schema";
import { fakeAssistant } from "@/dev/fake-assistant";
import { createFakeInstagram, fakeInstagramApp, fakeMetaApp } from "@/dev/fake-instagram";
import type { FactSheet } from "@/lib/hotel-facts/fact-sheet";
import { createUnifiedLoginApi } from "@/lib/instagram/api-unified";
import { createCreator } from "./creators";
import { createHotel } from "./hotels";
import { disconnectInstagram, finishInstagramConnect, refreshInstagramTokens, setAssistantOn, startInstagramConnect } from "./instagram";
import type { BotDeps } from "./instagram-bot";
import { receiveDataDeletion, receiveDeauthorize, receiveWebhook } from "./instagram-webhook";
import { addCreatorToHotel } from "./links";

// The assistant end to end with Meta's Unified Login: the creator connects
// through the pretend Facebook dialog, the pretend Instagram sends webhooks
// in Unified Login's format, signed with the Meta app's secret, and Creator
// Links answers on graph.facebook.com with the account's id in the path.
// instagram-bot.test.ts tests the bot itself, with Instagram Login.

const baseUrl = "https://go.creator-links.test";
const facebookUrl = "https://facebook.test";
const hour = 60 * 60 * 1000;
const day = 24 * hour;

let db: Db;
let clock: number;
let fake: ReturnType<typeof createFakeInstagram>;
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
  clock = Date.parse("2026-12-01T12:00:00Z");
  pending = [];
  sheets.clear();
  const instagram = createUnifiedLoginApi({
    appId: fakeMetaApp.appId,
    appSecret: fakeMetaApp.appSecret,
    configId: fakeMetaApp.configId,
    webhookVerifyToken: fakeMetaApp.verifyToken,
    loginUrl: facebookUrl,
    graphUrl: facebookUrl,
    fetch: async (url, init) => fake.handle(new Request(url, init)),
    now: () => clock,
  });
  deps = { instagram, assistant: fakeAssistant().assistant, facts: async (_db, id) => sheets.get(id) ?? null, baseUrl, now: () => new Date(clock) };
  fake = createFakeInstagram({
    appUrl: baseUrl,
    selfUrl: facebookUrl,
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

// The creator logs in through the pretend Facebook dialog, picks the
// business portfolio and @sara.travels, and allows Creator Links.
async function connect(creatorId: string, accounts = [fake.account.instagramId]) {
  const redirectUri = `${baseUrl}/creator/instagram/connected`;
  const dialog = new URL(await startInstagramConnect(db, deps.instagram, { creatorId, redirectUri }, new Date(clock)));
  expect(`${dialog.origin}${dialog.pathname}`).toBe(`${facebookUrl}/dialog/oauth`);
  expect(await (await fake.handle(new Request(dialog))).text()).toContain("Read and answer your messages");
  const allowed = await fake.handle(
    new Request(`${facebookUrl}/dialog/oauth`, {
      method: "POST",
      body: new URLSearchParams([
        ["choice", "allow"],
        ["login_with", "instagram"],
        ["redirect_uri", redirectUri],
        ["state", dialog.searchParams.get("state") ?? ""],
        ...accounts.map((id) => ["account", id]),
      ]),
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

async function settle() {
  while (pending.length > 0) await Promise.all(pending.splice(0));
}

const maria = "6100000000000001";
const almaPost = "18000000000000001";
const azulPost = "18000000000000002";

const sentTo = (followerId: string) =>
  fake.state.sent.filter((message) => message.to === followerId).map((m) => m.text).reverse();
const messages = () => db.select().from(instagramMessages).orderBy(instagramMessages.sentAt);
const account = async () => (await db.select().from(instagramAccounts).where(eq(instagramAccounts.creatorId, saraId)))[0];

describe("connecting", () => {
  it("keeps the shared account and a token that never runs out, and subscribes the account", async () => {
    expect(await account()).toMatchObject({
      instagramId: fake.account.instagramId,
      appUserId: fake.account.systemUserId,
      username: "sara.travels",
      tokenExpiresAt: null,
    });
    expect(fake.state.connectedWith).toBe("unified");
    expect(fake.state.subscribedFields).toEqual(["messages", "comments"]);
    // The daily renewal leaves it alone, even after months.
    expect(await refreshInstagramTokens(db, deps.instagram, new Date(clock + 200 * day))).toEqual({ refreshed: 0, problems: [] });
  });

  it("asks the creator to connect again before a token that does run out ends", async () => {
    fake.state.unifiedTokenDays = 60;
    await disconnectInstagram(db, saraId, deps.instagram, new Date(clock));
    await connect(saraId);
    expect((await account()).tokenExpiresAt?.getTime()).toBe(clock + 60 * day);
    clock += 2 * day;
    const { refreshed, problems } = await refreshInstagramTokens(db, deps.instagram, new Date(clock + 29 * day));
    expect(refreshed).toBe(0);
    expect(problems).toEqual(["@sara.travels: the connection ends on 2027-01-30 and can't be renewed here."]);
    expect((await account()).problem).toBe("The connection to Instagram ends on 2027-01-30. Disconnect and connect Instagram again to keep it.");
  });
});

describe("answering", () => {
  it("answers a comment with a private reply", async () => {
    await fake.act.comment(maria, almaPost, "omg where is this?? is breakfast included?");
    await settle();
    expect(sentTo(maria)[0]).toMatch(/^That's Hotel Alma in Lisbon\. Breakfast is included, served until 11\./);
    expect(sentTo(maria)[0]).toContain(`${baseUrl}/sara-alma?a=`);
    expect(fake.state.comments[0].privateReplies).toBe(1);
  });

  it("answers a question about a post shared with only its address", async () => {
    await fake.act.share(maria, azulPost, "is breakfast included?");
    await settle();
    const [share, question] = await messages();
    expect(share).toMatchObject({ kind: "share", postId: azulPost, outcome: "noted" });
    expect(question).toMatchObject({ kind: "message", outcome: "answered", hotelId: azulId });
    expect(sentTo(maria)).toEqual([expect.stringContaining("Breakfast costs €15 a person.")]);
  });

  it("answers a story reply and a plain message", async () => {
    await fake.act.storyReply(maria, "17900000000000001", "can I bring my dog?");
    await settle();
    expect(sentTo(maria)[0]).toContain("Dogs are welcome for €20 a night.");
    await fake.act.message("6100000000000002", "where did you stay in Porto? is breakfast included?");
    await settle();
    expect(sentTo("6100000000000002")[0]).toMatch(/^That's Casa Azul in Porto\./);
    // The answers' echoes didn't make the assistant think the creator took over.
    expect((await messages()).map((m) => m.outcome)).toEqual(["answered", "answered"]);
    expect((await messages()).map((m) => m.hotelId)).toEqual([almaId, azulId]);
  });

  it("refuses a webhook signed with anything but the Meta app's secret", async () => {
    const raw = JSON.stringify([{ object: "instagram", entry: [] }]);
    const request = (secret: string) =>
      new Request(`${baseUrl}/webhooks/instagram`, {
        method: "POST",
        headers: { "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}` },
        body: raw,
      });
    const receive = (secret: string) => receiveWebhook(db, request(secret), { instagram: deps.instagram, bot: deps, later: () => undefined });
    expect((await receive(fakeInstagramApp.appSecret)).status).toBe(401);
    expect((await receive(fakeMetaApp.appSecret)).status).toBe(200);
  });
});

describe("disconnecting", () => {
  it("unsubscribes the account, and nothing more is answered", async () => {
    await disconnectInstagram(db, saraId, deps.instagram, new Date(clock));
    expect(fake.state.subscribedFields).toEqual([]);
    expect((await account()).token).toBeNull();
    await fake.act.message(maria, "where did you stay in Lisbon?");
    await settle();
    expect(sentTo(maria)).toEqual([]);
    expect(await messages()).toEqual([]);
  });

  it("deletes the account's data on Meta's callbacks, signed with the Meta app's secret", async () => {
    await fake.act.comment(maria, almaPost, "where is this?");
    await settle();
    const [deauthorized, deletion] = await fake.act.removeApp();
    expect(deauthorized).toBe("Removed.");
    expect(JSON.parse(deletion).url).toMatch(/\/privacy\?deletion=/);
    expect(await messages()).toEqual([]);
    expect(await db.select().from(instagramAccounts)).toEqual([]);
  });
});

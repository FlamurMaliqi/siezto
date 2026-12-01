import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import {
  creators,
  hotels,
  instagramAccounts,
  instagramConnectRequests,
  instagramConversations,
  instagramDeletions,
  instagramMessages,
  instagramPosts,
  links,
} from "@/db/schema";
import { type Instagram, type InstagramAccess, InstagramError, type InstagramPost } from "@/lib/instagram/instagram";
import { InputError, isUuid } from "./errors";
import { decrypt, encrypt } from "./secrets";

// A creator's Instagram account (CRE-22): connecting it, the token, the
// assistant's switch, the posts and the hotel each one shows, the creator's
// tips, the numbers, and deleting followers' data. What the assistant does
// with each message is in instagram-bot.ts.

const minute = 60_000;
const day = 24 * 60 * minute;

// Followers' message texts and names are deleted after this many days; the
// counts stay (decided in the plan, 2026-11-24; Flamur can change it).
export const keepTextsDays = 30;

export type InstagramAccount = typeof instagramAccounts.$inferSelect;

export async function getInstagramAccount(db: Db, creatorId: string): Promise<InstagramAccount | null> {
  if (!isUuid(creatorId)) return null;
  const [row] = await db.select().from(instagramAccounts).where(eq(instagramAccounts.creatorId, creatorId));
  return row ?? null;
}

// The connected account a webhook is for, by Instagram's id for it.
export async function accountByInstagramId(db: Db, instagramId: string): Promise<InstagramAccount | null> {
  const [row] = await db
    .select()
    .from(instagramAccounts)
    .where(and(eq(instagramAccounts.instagramId, instagramId), isNull(instagramAccounts.disconnectedAt)));
  return row ?? null;
}

export const isConnected = (account: InstagramAccount | null): account is InstagramAccount & { token: string } =>
  account !== null && account.disconnectedAt === null && account.token !== null;

export function accountToken(account: InstagramAccount): string {
  if (!account.token) throw new InstagramError("Instagram isn't connected.");
  return decrypt(account.token);
}

// What Instagram's calls for this account need.
export function accountAccess(account: InstagramAccount): InstagramAccess {
  return { token: accountToken(account), instagramId: account.instagramId };
}

// The creator clicked "Connect Instagram": answers where to send them.
export async function startInstagramConnect(
  db: Db,
  instagram: Instagram,
  input: { creatorId: string; redirectUri: string },
  now = new Date(),
): Promise<string> {
  const state = randomBytes(24).toString("base64url");
  await db.delete(instagramConnectRequests).where(lt(instagramConnectRequests.createdAt, new Date(now.getTime() - day)));
  await db.insert(instagramConnectRequests).values({ state, creatorId: input.creatorId, createdAt: now });
  return instagram.authorizeUrl({ state, redirectUri: input.redirectUri });
}

// The creator came back from Instagram's sign-in. Only the creator who
// started it can finish it, within an hour.
export async function finishInstagramConnect(
  db: Db,
  instagram: Instagram,
  input: { creatorId: string; state: string; code: string; redirectUri: string },
  now = new Date(),
) {
  const [request] = await db
    .delete(instagramConnectRequests)
    .where(and(eq(instagramConnectRequests.state, input.state), eq(instagramConnectRequests.creatorId, input.creatorId)))
    .returning();
  if (!request || now.getTime() - request.createdAt.getTime() > 60 * minute) {
    throw new InputError("This sign-in with Instagram is too old or isn't yours. Please try again.");
  }
  const login = await instagram.connect({ code: input.code, redirectUri: input.redirectUri });
  const [taken] = await db
    .select({ creatorId: instagramAccounts.creatorId })
    .from(instagramAccounts)
    .where(and(eq(instagramAccounts.instagramId, login.instagramId), isNull(instagramAccounts.disconnectedAt)));
  if (taken && taken.creatorId !== input.creatorId) {
    throw new InputError(`@${login.username} is connected to another creator already.`);
  }
  const values = {
    instagramId: login.instagramId,
    appUserId: login.appUserId,
    username: login.username,
    token: encrypt(login.token),
    tokenExpiresAt: login.expiresAt,
    tokenIssuedAt: now,
    connectedAt: now,
    disconnectedAt: null,
    problem: null,
  };
  await db
    .insert(instagramAccounts)
    .values({ creatorId: input.creatorId, ...values })
    .onConflictDoUpdate({ target: instagramAccounts.creatorId, set: values });
  await syncPosts(db, instagram, input.creatorId).catch(() => undefined);
}

// Forgets the token and turns the assistant off. Where Meta allows it
// (Unified Login), it first stops the account's webhooks; if that fails,
// the creator is disconnected all the same. Meta keeps the approval until
// the creator removes Creator Links in Meta's settings.
export async function disconnectInstagram(db: Db, creatorId: string, instagram: Instagram | null = null, now = new Date()) {
  const account = await getInstagramAccount(db, creatorId);
  if (instagram?.unsubscribe && isConnected(account)) {
    await instagram.unsubscribe(accountAccess(account)).catch(() => undefined);
  }
  await db
    .update(instagramAccounts)
    .set({ token: null, tokenExpiresAt: null, disconnectedAt: now, assistantOn: false })
    .where(and(eq(instagramAccounts.creatorId, creatorId), isNull(instagramAccounts.disconnectedAt)));
}

export async function setAssistantOn(db: Db, creatorId: string, on: boolean) {
  const account = await getInstagramAccount(db, creatorId);
  if (on && !isConnected(account)) throw new InputError("Connect Instagram first.");
  await db.update(instagramAccounts).set({ assistantOn: on }).where(eq(instagramAccounts.creatorId, creatorId));
}

// A long-lived token lasts 60 days, and Instagram refreshes it once it's a
// day old. `npm run daily` refreshes each one with less than this left.
// Tokens that never run out (Unified Login's) are never due. One that runs
// out where Creator Links can't renew it gets a note asking the creator to
// connect again.
export const refreshWithinDays = 30;

export async function refreshInstagramTokens(db: Db, instagram: Instagram, now = new Date()) {
  const due = await db
    .select()
    .from(instagramAccounts)
    .where(
      and(
        isNull(instagramAccounts.disconnectedAt),
        isNotNull(instagramAccounts.token),
        lt(instagramAccounts.tokenExpiresAt, new Date(now.getTime() + refreshWithinDays * day)),
        lt(instagramAccounts.tokenIssuedAt, new Date(now.getTime() - day)),
      ),
    );
  const problems: string[] = [];
  let refreshed = 0;
  for (const account of due) {
    if (!instagram.refresh) {
      const ends = account.tokenExpiresAt?.toISOString().slice(0, 10) ?? "soon";
      await noteProblem(db, account.creatorId, `The connection to Instagram ends on ${ends}. Disconnect and connect Instagram again to keep it.`);
      problems.push(`@${account.username}: the connection ends on ${ends} and can't be renewed here.`);
      continue;
    }
    try {
      const fresh = await instagram.refresh(accountToken(account));
      await db
        .update(instagramAccounts)
        .set({ token: encrypt(fresh.token), tokenExpiresAt: fresh.expiresAt, tokenIssuedAt: now, problem: null })
        .where(eq(instagramAccounts.creatorId, account.creatorId));
      refreshed++;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await noteProblem(db, account.creatorId, `Instagram didn't renew the connection: ${message} Connect it again.`);
      problems.push(`@${account.username}: ${message}`);
    }
  }
  return { refreshed, problems };
}

export async function noteProblem(db: Db, creatorId: string, problem: string | null) {
  await db.update(instagramAccounts).set({ problem }).where(eq(instagramAccounts.creatorId, creatorId));
}

// The creator's hotels, for the assistant and their pages.
export async function creatorHotels(db: Db, creatorId: string) {
  if (!isUuid(creatorId)) return [];
  return db
    .select({
      linkId: links.id,
      hotelId: hotels.id,
      name: hotels.name,
      slug: links.slug,
      tips: links.tips,
      discountPercent: hotels.discountPercent,
      perk: hotels.perk,
    })
    .from(links)
    .innerJoin(hotels, eq(hotels.id, links.hotelId))
    .where(eq(links.creatorId, creatorId))
    .orderBy(asc(hotels.name));
}

// What the creator tells the assistant about a hotel, like "ask for the sea view".
export const tipsMaxLength = 500;

export async function setTips(db: Db, creatorId: string, hotelId: string, tips: string) {
  const text = tips.trim();
  if (text.length > tipsMaxLength) throw new InputError(`Keep the tips under ${tipsMaxLength} characters.`);
  const updated = isUuid(hotelId)
    ? await db
        .update(links)
        .set({ tips: text || null })
        .where(and(eq(links.creatorId, creatorId), eq(links.hotelId, hotelId)))
        .returning({ id: links.id })
    : [];
  if (updated.length === 0) throw new InputError("That isn't one of your hotels.");
}

// Fetches the creator's latest posts and keeps them, so the assistant and
// the creator's page know them. Hotels already set stay as they are.
export async function syncPosts(db: Db, instagram: Instagram, creatorId: string): Promise<InstagramPost[]> {
  const account = await getInstagramAccount(db, creatorId);
  if (!isConnected(account)) return [];
  const posts = await instagram.recentPosts(accountAccess(account));
  for (const post of posts) await keepPost(db, creatorId, post);
  return posts;
}

export async function keepPost(db: Db, creatorId: string, post: InstagramPost) {
  const fields = {
    kind: post.kind,
    caption: post.caption,
    permalink: post.permalink,
    pictureUrl: post.pictureUrl,
    postedAt: post.postedAt,
  };
  await db
    .insert(instagramPosts)
    .values({ id: post.id, creatorId, ...fields })
    .onConflictDoUpdate({ target: instagramPosts.id, set: fields, where: eq(instagramPosts.creatorId, creatorId) });
}

export async function getPost(db: Db, creatorId: string, postId: string) {
  const [row] = await db
    .select()
    .from(instagramPosts)
    .where(and(eq(instagramPosts.id, postId), eq(instagramPosts.creatorId, creatorId)));
  return row ?? null;
}

// The creator fixes the hotel a post shows, or says it shows none. The fix
// sticks: the assistant never changes it again.
export async function setPostHotel(db: Db, creatorId: string, postId: string, hotelId: string | null) {
  if (hotelId !== null && !(await creatorHotels(db, creatorId)).some((hotel) => hotel.hotelId === hotelId)) {
    throw new InputError("That isn't one of your hotels.");
  }
  const updated = await db
    .update(instagramPosts)
    .set({ hotelId, hotelSetBy: "creator" })
    .where(and(eq(instagramPosts.id, postId), eq(instagramPosts.creatorId, creatorId)))
    .returning({ id: instagramPosts.id });
  if (updated.length === 0) throw new InputError("That isn't one of your posts.");
}

// The assistant's guess for a post, unless someone placed it already.
export async function guessPostHotel(db: Db, creatorId: string, postId: string, hotelId: string | null) {
  await db
    .update(instagramPosts)
    .set({ hotelId, hotelSetBy: "assistant" })
    .where(and(eq(instagramPosts.id, postId), eq(instagramPosts.creatorId, creatorId), isNull(instagramPosts.hotelSetBy)));
}

// The creator's latest posts and stories, each with the hotel it shows and
// its numbers: questions, answers and clicks on the answers' links.
export async function listPostsWithNumbers(db: Db, creatorId: string, limit = 12) {
  if (!isUuid(creatorId)) return [];
  const posts = await db
    .select({
      id: instagramPosts.id,
      kind: instagramPosts.kind,
      caption: instagramPosts.caption,
      permalink: instagramPosts.permalink,
      pictureUrl: instagramPosts.pictureUrl,
      postedAt: instagramPosts.postedAt,
      hotelId: instagramPosts.hotelId,
      hotelName: hotels.name,
      hotelSetBy: instagramPosts.hotelSetBy,
    })
    .from(instagramPosts)
    .leftJoin(hotels, eq(hotels.id, instagramPosts.hotelId))
    .where(eq(instagramPosts.creatorId, creatorId))
    .orderBy(sql`${instagramPosts.postedAt} desc nulls last`)
    .limit(limit);
  const numbers = await numbersByPost(db, creatorId, posts.map((post) => post.id));
  return posts.map((post) => ({ ...post, ...(numbers.get(post.id) ?? { questions: 0, answers: 0, clicks: 0 }) }));
}

// Per post: how many followers asked, how many got an answer, and how many
// clicked its link. Messages that aren't about a post count under "".
export async function numbersByPost(db: Db, creatorId: string, postIds?: string[]) {
  const rows = await db
    .select({
      postId: instagramMessages.postId,
      questions: sql<number>`count(*) filter (where ${instagramMessages.outcome} <> 'noted')`.mapWith(Number),
      answers: sql<number>`count(*) filter (where ${instagramMessages.outcome} = 'answered')`.mapWith(Number),
      clicks: sql<number>`coalesce(sum(${instagramMessages.clicks}), 0)`.mapWith(Number),
    })
    .from(instagramMessages)
    .where(
      and(
        eq(instagramMessages.creatorId, creatorId),
        postIds ? (postIds.length > 0 ? inArray(instagramMessages.postId, postIds) : sql`false`) : undefined,
      ),
    )
    .groupBy(instagramMessages.postId);
  return new Map(rows.map(({ postId, ...numbers }) => [postId ?? "", numbers]));
}

// The creator's "Questions for you": what the assistant left for them, and
// what it answered, newest first.
export async function listQuestions(db: Db, creatorId: string, limit = 50) {
  if (!isUuid(creatorId)) return { left: [], answered: [] };
  const rows = await db
    .select({
      id: instagramMessages.id,
      kind: instagramMessages.kind,
      followerName: instagramMessages.followerName,
      text: instagramMessages.text,
      postId: instagramMessages.postId,
      permalink: instagramPosts.permalink,
      sentAt: instagramMessages.sentAt,
      outcome: instagramMessages.outcome,
      note: instagramMessages.note,
      answer: instagramMessages.answer,
      answeredAt: instagramMessages.answeredAt,
      clicks: instagramMessages.clicks,
      hotelName: hotels.name,
      textsDeleted: sql<boolean>`${instagramMessages.textsDeletedAt} is not null`.mapWith(Boolean),
    })
    .from(instagramMessages)
    .leftJoin(hotels, eq(hotels.id, instagramMessages.hotelId))
    .leftJoin(instagramPosts, eq(instagramPosts.id, instagramMessages.postId))
    .where(eq(instagramMessages.creatorId, creatorId))
    .orderBy(desc(instagramMessages.sentAt))
    .limit(limit * 2);
  return {
    left: rows.filter((row) => row.outcome === "left").slice(0, limit),
    answered: rows.filter((row) => row.outcome === "answered" || row.outcome === "asked").slice(0, limit),
  };
}

// Followers' texts and names go after 30 days, and so do the chats'
// details; the counts stay. Part of `npm run daily`.
export async function deleteOldTexts(db: Db, now = new Date()) {
  const before = new Date(now.getTime() - keepTextsDays * day);
  const conversations = await db
    .delete(instagramConversations)
    .where(
      or(
        lt(instagramConversations.lastFollowerMessageAt, before),
        and(isNull(instagramConversations.lastFollowerMessageAt), lt(instagramConversations.creatorRepliedAt, before)),
      ),
    )
    .returning({ followerId: instagramConversations.followerId });
  const messages = await db
    .update(instagramMessages)
    .set({ text: null, followerName: null, followerId: null, answer: null, textsDeletedAt: now })
    .where(and(lt(instagramMessages.sentAt, before), isNull(instagramMessages.textsDeletedAt)))
    .returning({ id: instagramMessages.id });
  return { messages: messages.length, conversations: conversations.length };
}

// Meta's callbacks name the account by an id the docs don't pin down: the
// one the sign-in answered with, or the account's own. Either matches.
const namedBy = (userId: string) => or(eq(instagramAccounts.appUserId, userId), eq(instagramAccounts.instagramId, userId));

// The creator removed Creator Links in Instagram's settings: Meta's
// deauthorize callback. The token stops working, so it's forgotten.
export async function instagramRemoved(db: Db, userId: string, now = new Date()) {
  await db
    .update(instagramAccounts)
    .set({ token: null, tokenExpiresAt: null, disconnectedAt: now, assistantOn: false })
    .where(and(namedBy(userId), isNull(instagramAccounts.disconnectedAt)));
}

// Meta's data-deletion callback: someone asked Meta to delete what Creator
// Links knows about their Instagram account. Deletes the account, its posts,
// and every message and chat it got, and answers the code they can check
// the deletion with. Unknown accounts get a code too: there's nothing to delete.
export async function deleteInstagramData(db: Db, userId: string, now = new Date()): Promise<string> {
  const code = randomBytes(9).toString("base64url");
  await db.transaction(async (tx) => {
    const accounts = await tx
      .select({ creatorId: instagramAccounts.creatorId })
      .from(instagramAccounts)
      .where(namedBy(userId));
    for (const { creatorId } of accounts) {
      await tx.delete(instagramConversations).where(eq(instagramConversations.creatorId, creatorId));
      await tx.delete(instagramMessages).where(eq(instagramMessages.creatorId, creatorId));
      await tx.delete(instagramPosts).where(eq(instagramPosts.creatorId, creatorId));
      await tx.delete(instagramConnectRequests).where(eq(instagramConnectRequests.creatorId, creatorId));
      await tx.delete(instagramAccounts).where(eq(instagramAccounts.creatorId, creatorId));
    }
    await tx.insert(instagramDeletions).values({ code, requestedAt: now, doneAt: now });
  });
  return code;
}

export async function getDeletion(db: Db, code: string) {
  const [row] = await db.select().from(instagramDeletions).where(eq(instagramDeletions.code, code));
  return row ?? null;
}

// The creator's name as followers see it in the label.
export async function creatorName(db: Db, creatorId: string): Promise<string | null> {
  const [row] = await db.select({ name: creators.name }).from(creators).where(eq(creators.id, creatorId));
  return row?.name ?? null;
}

// For the slug route: counts a click on an answer's link, if the tag is one
// of this link's answers. Nothing about the guest is stored.
export async function countAnswerClick(db: Db, tag: string, slug: string) {
  if (!/^[A-Za-z0-9_-]{1,16}$/.test(tag)) return;
  await db
    .update(instagramMessages)
    .set({ clicks: sql`${instagramMessages.clicks} + 1` })
    .where(
      and(
        eq(instagramMessages.clickTag, tag),
        sql`exists (select 1 from ${links} where ${links.slug} = ${slug} and ${links.creatorId} = ${instagramMessages.creatorId} and ${links.hotelId} = ${instagramMessages.hotelId})`,
      ),
    );
}

import { randomBytes } from "node:crypto";
import { and, count, desc, eq, gt, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { codes, instagramConversations, instagramMessages, instagramPosts } from "@/db/schema";
import {
  answerMaxLength,
  type Assistant,
  AssistantError,
  type HotelChoice,
  type Picture,
  type WhichHotel,
  type WhichHotelInput,
} from "@/lib/assistant/assistant";
import type { FactSheet } from "@/lib/hotel-facts/fact-sheet";
import type { CommentEvent, InstagramEvent, MessageEvent } from "@/lib/instagram/events";
import { type Instagram, type InstagramAccess, InstagramError } from "@/lib/instagram/instagram";
import {
  accountAccess,
  accountByInstagramId,
  creatorHotels,
  creatorName,
  getInstagramAccount,
  getPost,
  guessPostHotel,
  isConnected,
  keepPost,
} from "./instagram";

// The creator's Instagram assistant (CRE-22). A follower asks about a hotel
// in a comment or a message; the assistant works out which of the creator's
// hotels they mean, answers from what Creator Links knows, and our code adds
// the creator's link and the "automatic answer" label. When it isn't sure,
// or the message isn't about one of the creator's hotels, it sends nothing
// and the message waits on the creator's "Questions for you" list.
//
// It works in two steps. takeInEvents runs while Instagram's webhook waits:
// it keeps what's new, so a message that arrives twice counts once.
// answerMessage runs after the webhook was answered, for each one kept.

export const botRules = {
  // Instagram's own limits: a message may be answered for 24 hours, a
  // comment gets one private reply within 7 days.
  messageHours: 24,
  commentDays: 7,
  // So a long chat goes to the creator.
  answersPerFollowerPerDay: 3,
  // Asking which hotel offers at most this many; more, and it asks which trip.
  hotelsToOffer: 3,
  // A share or story reply this recent tells which post a plain message is about.
  contextMinutes: 10,
};

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

export type BotDeps = {
  instagram: Instagram;
  // Null without ANTHROPIC_API_KEY: then nothing is sent.
  assistant: Assistant | null;
  // The hotel's fact sheet (src/server/hotel-facts.ts).
  facts: (db: Db, hotelId: string) => Promise<FactSheet | null>;
  // Where the creators' links start, like https://go.example.com.
  baseUrl: string;
  now?: () => Date;
};

// The label our code adds to everything the assistant sends.
export const label = (creator: string) => `Automatic answer from ${creator}'s assistant`;

// A message kept to work on. A shared post's caption isn't kept: it may be
// someone else's text, so it's only passed on to the assistant.
export type KeptMessage = { id: string; share: SharedPost | null };
export type SharedPost = { caption: string | null };

// Keeps the new messages and comments from a webhook, and answers the ones
// to work on. Nothing is kept for an account that isn't connected, or while
// its assistant is off; the creator's own messages and comments are never
// answered, but tell the assistant to stay out of that chat.
export async function takeInEvents(db: Db, events: InstagramEvent[], now = new Date()): Promise<KeptMessage[]> {
  const kept: KeptMessage[] = [];
  for (const event of events) {
    const account = await accountByInstagramId(db, event.accountId);
    if (!isConnected(account)) continue;
    const id =
      event.type === "comment"
        ? await takeInComment(db, account.creatorId, account.instagramId, account.assistantOn, event, now)
        : await takeInMessage(db, account.creatorId, account.instagramId, account.assistantOn, event, now);
    if (id) kept.push({ id, share: event.type === "message" && event.share ? { caption: event.share.caption } : null });
  }
  return kept;
}

async function takeInComment(
  db: Db,
  creatorId: string,
  instagramId: string,
  assistantOn: boolean,
  event: CommentEvent,
  now: Date,
): Promise<string | null> {
  if (event.from.id === instagramId) {
    // The creator answered a follower's comment themselves.
    if (event.parentId) {
      const [parent] = await db
        .select({ followerId: instagramMessages.followerId })
        .from(instagramMessages)
        .where(and(eq(instagramMessages.creatorId, creatorId), eq(instagramMessages.externalId, event.parentId)));
      if (parent?.followerId) await creatorReplied(db, creatorId, parent.followerId, now);
    }
    return null;
  }
  if (!assistantOn) return null;
  const [kept] = await db
    .insert(instagramMessages)
    .values({
      creatorId,
      externalId: event.commentId,
      kind: "comment",
      followerId: event.from.id,
      followerName: event.from.username,
      postId: event.postId,
      text: event.text,
      sentAt: event.sentAt,
    })
    .onConflictDoNothing()
    .returning({ id: instagramMessages.id });
  return kept?.id ?? null;
}

async function takeInMessage(
  db: Db,
  creatorId: string,
  instagramId: string,
  assistantOn: boolean,
  event: MessageEvent,
  now: Date,
): Promise<string | null> {
  if (event.deleted) {
    // The follower deleted it, so its text goes too.
    await db
      .update(instagramMessages)
      .set({ text: null })
      .where(and(eq(instagramMessages.creatorId, creatorId), eq(instagramMessages.externalId, event.messageId)));
    return null;
  }
  if (event.echo || event.senderId === instagramId) {
    // Something the creator's account sent. The assistant's own answers
    // carry the label; anything else the creator wrote themselves.
    const ours =
      (event.text !== null && event.text.includes("Automatic answer from ")) ||
      (await db
        .select({ id: instagramMessages.id })
        .from(instagramMessages)
        .where(and(eq(instagramMessages.creatorId, creatorId), eq(instagramMessages.answerId, event.messageId)))
        .then((rows) => rows.length > 0));
    if (!ours) await creatorReplied(db, creatorId, event.recipientId, now);
    return null;
  }
  if (!assistantOn) return null;
  if (event.story) {
    // Kept as a post, so the guess for it can be remembered and fixed. The
    // picture's address changes, so the newest one is kept.
    await db
      .insert(instagramPosts)
      .values({ id: event.story.id, creatorId, kind: "story", pictureUrl: event.story.url, postedAt: event.sentAt })
      .onConflictDoUpdate({
        target: instagramPosts.id,
        set: { pictureUrl: event.story.url },
        where: eq(instagramPosts.creatorId, creatorId),
      });
  }
  const [kept] = await db
    .insert(instagramMessages)
    .values({
      creatorId,
      externalId: event.messageId,
      kind: event.story ? "story_reply" : event.share ? "share" : "message",
      followerId: event.senderId,
      postId: event.story?.id ?? event.share?.postId ?? null,
      text: event.text,
      sentAt: event.sentAt,
    })
    .onConflictDoNothing()
    .returning({ id: instagramMessages.id });
  if (!kept) return null;
  await db
    .insert(instagramConversations)
    .values({ creatorId, followerId: event.senderId, lastFollowerMessageAt: event.sentAt })
    .onConflictDoUpdate({
      target: [instagramConversations.creatorId, instagramConversations.followerId],
      set: { lastFollowerMessageAt: sql`greatest(${instagramConversations.lastFollowerMessageAt}, excluded.last_follower_message_at)` },
    });
  return kept.id;
}

async function creatorReplied(db: Db, creatorId: string, followerId: string, now: Date) {
  await db
    .insert(instagramConversations)
    .values({ creatorId, followerId, creatorRepliedAt: now })
    .onConflictDoUpdate({
      target: [instagramConversations.creatorId, instagramConversations.followerId],
      set: { creatorRepliedAt: now },
    });
}

// Works out one kept message: answers it, asks which hotel, or leaves it
// for the creator with a note why. Never throws for something the creator
// should see: that goes in the note.
export async function answerMessage(db: Db, deps: BotDeps, messageId: string, share: SharedPost | null = null) {
  const now = deps.now?.() ?? new Date();
  const [message] = await db.select().from(instagramMessages).where(eq(instagramMessages.id, messageId));
  if (!message || message.outcome !== "waiting") return;
  const leave = (note: string, hotelId: string | null = null) =>
    db
      .update(instagramMessages)
      .set({ outcome: "left", note, hotelId })
      .where(eq(instagramMessages.id, messageId));

  try {
    const account = await getInstagramAccount(db, message.creatorId);
    if (!isConnected(account)) return await leave("Instagram isn't connected anymore.");
    if (!account.assistantOn) return await leave("The assistant was off.");
    if (!deps.assistant) return await leave("The assistant can't answer yet: the AI isn't set up on Creator Links.");
    const followerId = message.followerId ?? "";
    if (message.kind !== "comment" && !message.followerName && followerId) {
      // Messages don't say who sent them; the creator's list should.
      const followerName = await deps.instagram.followerName(accountAccess(account), followerId).catch(() => null);
      if (followerName) await db.update(instagramMessages).set({ followerName }).where(eq(instagramMessages.id, messageId));
    }
    const [conversation] = await db
      .select()
      .from(instagramConversations)
      .where(and(eq(instagramConversations.creatorId, message.creatorId), eq(instagramConversations.followerId, followerId)));
    if (conversation?.creatorRepliedAt) return await leave("You're answering this chat yourself.");

    const age = now.getTime() - message.sentAt.getTime();
    if (message.kind === "comment" ? age > botRules.commentDays * day : age > botRules.messageHours * hour) {
      return await leave("It came in too late: Instagram no longer lets anyone answer it.");
    }
    if ((await answersToday(db, message.creatorId, followerId, now)) >= botRules.answersPerFollowerPerDay) {
      return await leave(`The assistant already answered this follower ${botRules.answersPerFollowerPerDay} times today.`);
    }
    if (message.kind !== "comment" && !message.text) {
      // Not a question: kept only so the follower's next message can say "where is this?".
      return await db.update(instagramMessages).set({ outcome: "noted" }).where(eq(instagramMessages.id, messageId));
    }

    const hotelList = await creatorHotels(db, message.creatorId);
    if (hotelList.length === 0) return await leave("You have no hotels on Creator Links yet.");
    const sheets = new Map(await Promise.all(hotelList.map(async (h) => [h.hotelId, await deps.facts(db, h.hotelId)] as const)));
    const choices: HotelChoice[] = hotelList.map((h) => ({
      id: h.hotelId,
      name: h.name,
      town: sheets.get(h.hotelId)?.town ?? null,
      country: sheets.get(h.hotelId)?.country ?? null,
    }));
    const name = (await creatorName(db, message.creatorId)) ?? "the creator";
    const access = accountAccess(account);
    const ctx = { db, deps, access, creatorId: message.creatorId, creatorName: name, choices };

    // The follower answers "Do you mean …?": the assistant asked once, and
    // now answers what was asked then.
    let question = message.text ?? "";
    let picked: Picked;
    const asked = conversation?.askedAt && now.getTime() - conversation.askedAt.getTime() < botRules.messageHours * hour;
    if (asked && message.kind === "message" && conversation.askedHotelIds && conversation.askedAboutId) {
      const offered = choices.filter((choice) => conversation.askedHotelIds?.includes(choice.id));
      const [before] = await db
        .select({ text: instagramMessages.text })
        .from(instagramMessages)
        .where(eq(instagramMessages.id, conversation.askedAboutId));
      await clearAsk(db, message.creatorId, followerId);
      const result = await whichHotel(ctx, { message: question, post: null, nearbyPosts: [], earlierHotelId: null }, offered);
      picked = result.hotelId ? result : { ...result, hotelId: null, candidates: [], about: false };
      if (!picked.hotelId) return await leave("The follower's reply didn't say which hotel.");
      question = [before?.text, question].filter(Boolean).join("\n");
    } else {
      picked = await placeMessage(ctx, message, share, conversation?.hotelId ?? null);
    }

    if (!picked.about) return await leave("It isn't about one of your hotels.");
    if (!picked.hotelId) {
      if (asked) return await leave("Still not sure which hotel the follower means.");
      return await askWhichHotel(ctx, message, picked);
    }

    const hotel = hotelList.find((h) => h.hotelId === picked.hotelId);
    if (!hotel) return await leave("It isn't about one of your hotels.");
    const [current] = await db
      .select({ code: codes.code })
      .from(codes)
      .where(and(eq(codes.linkId, hotel.linkId), isNull(codes.retiredAt)));
    const sheet = sheets.get(hotel.hotelId) ?? null;
    const reply = await deps.assistant.answer({
      creatorName: name,
      message: question,
      hotel: {
        name: hotel.name,
        town: sheet?.town ?? null,
        country: sheet?.country ?? null,
        facts: sheet?.facts ?? [],
        tips: hotel.tips,
        discountPercent: hotel.discountPercent,
        perk: hotel.perk,
        code: current?.code ?? null,
      },
    });
    if (!reply.answer || !reply.sure) return await leave(reply.why ?? "The assistant wasn't sure of the answer.", hotel.hotelId);
    const answer = reply.answer.trim();
    if (hasWebAddress(answer)) return await leave("The assistant's answer had a web address in it.", hotel.hotelId);
    if (answer.length > answerMaxLength) return await leave("The assistant's answer was too long.", hotel.hotelId);

    const tag = randomBytes(6).toString("base64url");
    const link = `${deps.baseUrl.replace(/\/+$/, "")}/${hotel.slug}?a=${tag}`;
    const text = `${answer}\n\n${link}\n\n${label(name)}`;
    await send(ctx, message, { outcome: "answered", text, hotelId: hotel.hotelId, clickTag: tag });
    await db
      .update(instagramConversations)
      .set({ hotelId: hotel.hotelId })
      .where(and(eq(instagramConversations.creatorId, message.creatorId), eq(instagramConversations.followerId, followerId)));
  } catch (error) {
    if (error instanceof AssistantError) return await leave(`The assistant couldn't help: ${error.message}`);
    if (error instanceof InstagramError) return await leave(`Instagram refused: ${error.message}`);
    await leave("Something went wrong; the assistant left it for you.");
    throw error;
  }
}

type Context = {
  db: Db;
  deps: BotDeps;
  access: InstagramAccess;
  creatorId: string;
  creatorName: string;
  choices: HotelChoice[];
};

// Which hotel: one for sure, or the ones it could be. `about` is false when
// it isn't about a place to stay at all.
type Picked = { about: boolean; hotelId: string | null; candidates: string[]; language: string };

async function whichHotel(
  ctx: Context,
  input: Omit<WhichHotelInput, "creatorName" | "hotels">,
  hotels = ctx.choices,
): Promise<Picked> {
  if (!ctx.deps.assistant) throw new AssistantError("The AI isn't set up.");
  const result: WhichHotel = await ctx.deps.assistant.whichHotel({ ...input, creatorName: ctx.creatorName, hotels });
  // Only the creator's own hotels count, whatever the AI answered.
  const candidates = [...new Set(result.hotelIds)].filter((id) => hotels.some((hotel) => hotel.id === id));
  const hotelId = result.sure && candidates.length === 1 ? candidates[0] : null;
  return { about: result.aboutAPlaceToStay, hotelId, candidates, language: result.language };
}

// For a comment, a shared post or a story reply, the post tells the hotel:
// the one remembered for it, or the AI's guess, which is then remembered.
// A plain message is compared with the creator's hotels and their towns.
async function placeMessage(
  ctx: Context,
  message: typeof instagramMessages.$inferSelect,
  share: SharedPost | null,
  earlierHotelId: string | null,
): Promise<Picked> {
  const text = message.text;
  let postId = message.postId;
  let shared = share;
  if (message.kind === "message") {
    // A post or story the follower shared just before, like a Reel and then "where is this?".
    const [recent] = await ctx.db
      .select({ postId: instagramMessages.postId })
      .from(instagramMessages)
      .where(
        and(
          eq(instagramMessages.creatorId, ctx.creatorId),
          eq(instagramMessages.followerId, message.followerId ?? ""),
          inArray(instagramMessages.kind, ["share", "story_reply"]),
          gte(instagramMessages.sentAt, new Date(message.sentAt.getTime() - botRules.contextMinutes * minute)),
          lte(instagramMessages.sentAt, message.sentAt),
        ),
      )
      .orderBy(desc(instagramMessages.sentAt))
      .limit(1);
    postId = recent?.postId ?? null;
    shared = null;
  }
  const known = postId ? await ensurePost(ctx, postId, message.kind === "story_reply" ? "story" : "post") : null;

  // The creator's own post or story, placed already. Whether the message
  // asks something about it, the answer decides.
  const placedAs = (hotelId: string): Picked => ({ about: true, hotelId, candidates: [hotelId], language: "en" });
  if (known?.hotelSetBy && known.hotelId) return placedAs(known.hotelId);

  // Place the post itself first, once, so later questions about it are quick.
  let picture: Picture | null = null;
  let nearbyPosts: WhichHotelInput["nearbyPosts"] = [];
  if (known?.kind === "story") {
    picture = known.pictureUrl ? await ctx.deps.instagram.fetchPicture(known.pictureUrl).catch(() => null) : null;
    nearbyPosts = await postsAround(ctx, message.sentAt);
  }
  const post = known
    ? { caption: known.caption, picture }
    : shared
      ? { caption: shared.caption, picture: null }
      : null;
  if (known && !known.hotelSetBy && (post?.caption || picture || nearbyPosts.length > 0)) {
    const placed = await whichHotel(ctx, { message: null, post, nearbyPosts, earlierHotelId: null });
    await guessPostHotel(ctx.db, ctx.creatorId, known.id, placed.hotelId);
    if (placed.hotelId) return placedAs(placed.hotelId);
  }
  return whichHotel(ctx, { message: text, post, nearbyPosts, earlierHotelId });
}

// The post or story, as kept; a post not kept yet is fetched from
// Instagram, which only answers for the creator's own posts.
async function ensurePost(ctx: Context, postId: string, kind: "post" | "story") {
  const kept = await getPost(ctx.db, ctx.creatorId, postId);
  if (kept && (kept.caption !== null || kept.kind === "story")) return kept;
  if (kind === "story") return kept;
  const fetched = await ctx.deps.instagram.post(ctx.access, postId).catch(() => null);
  if (!fetched) return kept;
  await keepPost(ctx.db, ctx.creatorId, fetched);
  return getPost(ctx.db, ctx.creatorId, postId);
}

// The creator's posts from the days around a story, for the AI.
async function postsAround(ctx: Context, at: Date) {
  const rows = await ctx.db
    .select({ caption: instagramPosts.caption, postedAt: instagramPosts.postedAt })
    .from(instagramPosts)
    .where(
      and(
        eq(instagramPosts.creatorId, ctx.creatorId),
        eq(instagramPosts.kind, "post"),
        gte(instagramPosts.postedAt, new Date(at.getTime() - 3 * day)),
        lte(instagramPosts.postedAt, new Date(at.getTime() + day)),
      ),
    )
    .orderBy(desc(instagramPosts.postedAt))
    .limit(10);
  return rows
    .filter((row) => row.caption)
    .map((row) => ({ caption: row.caption ?? "", postedOn: row.postedAt?.toISOString().slice(0, 10) ?? "" }));
}

// "Do you mean Hotel Alma in Lisbon or Casa Azul in Porto?", once per chat.
async function askWhichHotel(ctx: Context, message: typeof instagramMessages.$inferSelect, picked: Picked) {
  const offered = picked.candidates.length > 0 ? picked.candidates : ctx.choices.map((choice) => choice.id);
  const hotels = offered.map((id) => ctx.choices.find((choice) => choice.id === id)).filter((h) => h !== undefined);
  const text = `${whichHotelQuestion(hotels, picked.language)}\n\n${label(ctx.creatorName)}`;
  await send(ctx, message, { outcome: "asked", text, hotelId: null, clickTag: null });
  await ctx.db
    .insert(instagramConversations)
    .values({
      creatorId: ctx.creatorId,
      followerId: message.followerId ?? "",
      askedAt: ctx.deps.now?.() ?? new Date(),
      askedHotelIds: hotels.map((hotel) => hotel.id),
      askedAboutId: message.id,
    })
    .onConflictDoUpdate({
      target: [instagramConversations.creatorId, instagramConversations.followerId],
      set: { askedAt: ctx.deps.now?.() ?? new Date(), askedHotelIds: hotels.map((h) => h.id), askedAboutId: message.id },
    });
}

async function clearAsk(db: Db, creatorId: string, followerId: string) {
  await db
    .update(instagramConversations)
    .set({ askedAt: null, askedHotelIds: null, askedAboutId: null })
    .where(and(eq(instagramConversations.creatorId, creatorId), eq(instagramConversations.followerId, followerId)));
}

const questions: Record<string, { mean: (list: string) => string; trip: string; or: string; in: string }> = {
  en: { mean: (list) => `Do you mean ${list}?`, trip: "Which trip do you mean?", or: " or ", in: "in" },
  de: { mean: (list) => `Meinst du ${list}?`, trip: "Welche Reise meinst du?", or: " oder ", in: "in" },
  pt: { mean: (list) => `Referes-te a ${list}?`, trip: "De que viagem estás a falar?", or: " ou ", in: "em" },
  es: { mean: (list) => `¿Te refieres a ${list}?`, trip: "¿Qué viaje quieres decir?", or: " o ", in: "en" },
  fr: { mean: (list) => `Tu parles de ${list} ?`, trip: "De quel voyage parles-tu ?", or: " ou ", in: "à" },
  it: { mean: (list) => `Intendi ${list}?`, trip: "Quale viaggio intendi?", or: " o ", in: "a" },
};

// In the follower's language where we have it, otherwise in English.
export function whichHotelQuestion(hotels: HotelChoice[], language: string): string {
  const words = questions[language.toLowerCase().slice(0, 2)] ?? questions.en;
  if (hotels.length === 0 || hotels.length > botRules.hotelsToOffer) return words.trip;
  const names = hotels.map((hotel) => (hotel.town ? `${hotel.name} ${words.in} ${hotel.town}` : hotel.name));
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")}${words.or}${names.at(-1)}`;
  return words.mean(list);
}

// Takes one of the follower's daily answers, then sends. Taking it in a
// transaction, under a lock for this chat, keeps two messages sent at once
// from both passing the limit.
async function send(
  ctx: Context,
  message: typeof instagramMessages.$inferSelect,
  answer: { outcome: "answered" | "asked"; text: string; hotelId: string | null; clickTag: string | null },
) {
  const now = ctx.deps.now?.() ?? new Date();
  const followerId = message.followerId ?? "";
  const taken = await ctx.db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${ctx.creatorId}:${followerId}`}))`);
    if ((await answersToday(tx, ctx.creatorId, followerId, now)) >= botRules.answersPerFollowerPerDay) return false;
    await tx
      .update(instagramMessages)
      .set({ outcome: answer.outcome, hotelId: answer.hotelId, answer: answer.text, answeredAt: now, clickTag: answer.clickTag })
      .where(eq(instagramMessages.id, message.id));
    return true;
  });
  if (!taken) {
    await ctx.db
      .update(instagramMessages)
      .set({ outcome: "left", note: `The assistant already answered this follower ${botRules.answersPerFollowerPerDay} times today.` })
      .where(eq(instagramMessages.id, message.id));
    return;
  }
  try {
    // A comment gets Instagram's private reply; everything else a message.
    const to = message.kind === "comment" ? { commentId: message.externalId } : { userId: followerId };
    const answerId = await ctx.deps.instagram.send(ctx.access, to, answer.text);
    await ctx.db.update(instagramMessages).set({ answerId }).where(eq(instagramMessages.id, message.id));
  } catch (error) {
    await ctx.db
      .update(instagramMessages)
      .set({ outcome: "waiting", answer: null, answeredAt: null, clickTag: null })
      .where(eq(instagramMessages.id, message.id));
    throw error;
  }
}

async function answersToday(db: Pick<Db, "select">, creatorId: string, followerId: string, now: Date) {
  const [{ sent }] = await db
    .select({ sent: count() })
    .from(instagramMessages)
    .where(
      and(
        eq(instagramMessages.creatorId, creatorId),
        eq(instagramMessages.followerId, followerId),
        inArray(instagramMessages.outcome, ["answered", "asked"]),
        gt(instagramMessages.answeredAt, new Date(now.getTime() - day)),
      ),
    );
  return sent;
}

// The AI never writes links: ours is added below its answer. An answer that
// has one anyway isn't sent.
export function hasWebAddress(text: string): boolean {
  return /\bhttps?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|net|org|io|co|info|biz|travel|hotel|[a-z]{2})\b/i.test(text);
}

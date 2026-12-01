import type { InstagramEvent, MessageEvent } from "./events";

// Reads Instagram's webhook body (docs/research/instagram.md, "What the
// webhooks contain") into the events the assistant works on. Meta's
// examples disagree in a few places, and its two setups (Instagram Login
// and Unified Login) differ a little, so it takes each shape they show: a
// body that's an object or an array of them, comments with or without the
// `changes` list, the comment's id as `id` or `comment_id`, times in
// seconds or milliseconds, and a shared post with its id or only its
// address. Anything else, like reactions, "seen" or Unified Login's
// separate `mentions`, is left out.
export function readWebhook(body: unknown): InstagramEvent[] {
  const events: InstagramEvent[] = [];
  for (const item of Array.isArray(body) ? body : [body]) {
    const root = record(item);
    if (root?.object !== "instagram" || !Array.isArray(root.entry)) continue;
    for (const entry of root.entry.map(record)) {
      if (!entry || entry.id === undefined) continue;
      const accountId = String(entry.id);
      for (const messaging of Array.isArray(entry.messaging) ? entry.messaging.map(record) : []) {
        const event = messageEvent(accountId, messaging);
        if (event) events.push(event);
      }
      const changes = Array.isArray(entry.changes) ? entry.changes.map(record) : entry.field ? [entry] : [];
      for (const change of changes) {
        if (change?.field !== "comments") continue;
        const value = record(change.value);
        const from = record(value?.from);
        const media = record(value?.media);
        const id = value?.id ?? value?.comment_id;
        if (!value || !from?.id || !media?.id || id === undefined || typeof value.text !== "string") continue;
        events.push({
          type: "comment",
          accountId,
          commentId: String(id),
          parentId: value.parent_id !== undefined ? String(value.parent_id) : null,
          postId: String(media.id),
          from: { id: String(from.id), username: typeof from.username === "string" ? from.username : null },
          text: value.text,
          sentAt: time(value.timestamp ?? value.created_time ?? entry.time),
        });
      }
    }
  }
  return events;
}

function messageEvent(accountId: string, messaging: Record<string, unknown> | null): MessageEvent | null {
  const message = record(messaging?.message);
  const sender = record(messaging?.sender);
  const recipient = record(messaging?.recipient);
  if (!message || typeof message.mid !== "string" || !sender?.id || !recipient?.id) return null;
  const story = record(record(message.reply_to)?.story);
  const attachments = Array.isArray(message.attachments) ? message.attachments.map(record) : [];
  // A shared post is ig_post (share before February 2026); a shared Reel is ig_reel or reel.
  const shared = attachments.find((a) => ["ig_post", "share", "ig_reel", "reel"].includes(String(a?.type)));
  const payload = record(shared?.payload);
  const postId = payload?.ig_post_media_id ?? payload?.reel_video_id ?? payload?.id ?? assetId(payload?.url);
  return {
    type: "message",
    accountId,
    messageId: message.mid,
    senderId: String(sender.id),
    recipientId: String(recipient.id),
    sentAt: time(messaging?.timestamp),
    echo: message.is_echo === true,
    deleted: message.is_deleted === true,
    text: typeof message.text === "string" && message.text.trim() !== "" ? message.text : null,
    story: story?.id !== undefined ? { id: String(story.id), url: typeof story.url === "string" ? story.url : null } : null,
    share: shared
      ? {
          postId: postId !== undefined && postId !== null ? String(postId) : null,
          caption: typeof payload?.title === "string" ? payload.title : null,
          url: typeof payload?.url === "string" ? payload.url : null,
        }
      : null,
  };
}

// Unified Login may send a shared post with only its address. In Meta's
// sample, the address's asset_id is the post's id.
function assetId(url: unknown): string | undefined {
  if (typeof url !== "string" || !URL.canParse(url)) return undefined;
  const id = new URL(url).searchParams.get("asset_id");
  return id && /^\d+$/.test(id) ? id : undefined;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

// Milliseconds in most examples, seconds in some, or an ISO time.
function time(value: unknown): Date {
  if (typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value))) {
    const number = Number(value);
    return new Date(number < 1e12 ? number * 1000 : number);
  }
  if (typeof value === "string" && !Number.isNaN(Date.parse(value))) return new Date(value);
  return new Date();
}

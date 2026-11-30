// What Instagram's webhooks tell Creator Links, as the bot uses it.
// webhooks.ts reads Instagram's own shapes into these.

// A follower commented on one of the creator's posts, or the creator
// commented themselves.
export type CommentEvent = {
  type: "comment";
  // The creator's Instagram account the webhook is for.
  accountId: string;
  commentId: string;
  // The comment it replies to, for a reply.
  parentId: string | null;
  postId: string;
  from: { id: string; username: string | null };
  text: string;
  sentAt: Date;
};

// A message in the creator's inbox: from a follower, or an echo of one the
// creator's account sent (by the creator, or by the assistant).
export type MessageEvent = {
  type: "message";
  accountId: string;
  messageId: string;
  senderId: string;
  recipientId: string;
  sentAt: Date;
  echo: boolean;
  // The follower deleted it: Meta's terms say to delete it too.
  deleted: boolean;
  text: string | null;
  // A reply to one of the creator's stories.
  story: { id: string; url: string | null } | null;
  // A post or Reel the follower shared into the chat.
  share: { postId: string | null; caption: string | null; url: string | null } | null;
};

export type InstagramEvent = CommentEvent | MessageEvent;

import type { Picture } from "@/lib/assistant/assistant";

// What Creator Links does with Instagram, through the Instagram API with
// Instagram Login (docs/research/instagram.md). api.ts talks to the real
// one; tests and laptops use the pretend Instagram in src/dev.

export type InstagramPost = {
  id: string;
  kind: "post" | "story";
  caption: string | null;
  permalink: string | null;
  // A picture to show the creator: the post's image, or a video's cover.
  pictureUrl: string | null;
  postedAt: Date | null;
};

// The account a creator connected, and its long-lived token.
export type InstagramLogin = {
  token: string;
  expiresAt: Date;
  // The id Instagram's sign-in answered with, which the deauthorize and
  // data-deletion callbacks name.
  appUserId: string;
  // The id its webhooks name, and its @name.
  instagramId: string;
  username: string;
};

export type Recipient = { userId: string } | { commentId: string };

export type Instagram = {
  // Where to send the creator to approve Creator Links.
  authorizeUrl(input: { state: string; redirectUri: string }): string;
  // After the approval: swaps the code for a long-lived token, reads the
  // account, and subscribes it to comments and messages.
  connect(input: { code: string; redirectUri: string }): Promise<InstagramLogin>;
  // A new long-lived token for one at least a day old that hasn't run out.
  refresh(token: string): Promise<{ token: string; expiresAt: Date }>;
  // The creator's latest posts, newest first.
  recentPosts(token: string): Promise<InstagramPost[]>;
  // One of the creator's posts, or null if it isn't theirs or is gone.
  post(token: string, id: string): Promise<InstagramPost | null>;
  // A follower's @name, which Instagram gives once they messaged the account.
  followerName(token: string, followerId: string): Promise<string | null>;
  // Sends a message, or the private reply to a comment, and answers its id.
  send(token: string, to: Recipient, text: string): Promise<string>;
  // A story's or post's picture for the AI, or null when it isn't one.
  fetchPicture(url: string): Promise<Picture | null>;
  // The webhook's signature header against the raw body.
  checkSignature(rawBody: string, signature: string | null): boolean;
  // The token Meta sends when it checks the webhook address.
  checkVerifyToken(token: string | null): boolean;
  // The deauthorize and data-deletion callbacks' signed_request, or null if
  // the signature is wrong.
  readSignedRequest(signedRequest: string): { userId: string } | null;
};

// Instagram refused or couldn't be reached. The message is safe to show the
// creator. Code and subcode are Instagram's, when it gave them.
export class InstagramError extends Error {
  constructor(
    message: string,
    readonly code: number | null = null,
    readonly subcode: number | null = null,
  ) {
    super(message);
  }
}

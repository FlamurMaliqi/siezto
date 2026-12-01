import { expect, it } from "vitest";
import { readWebhook } from "./webhooks";

// The shapes in docs/research/instagram.md, "What the webhooks contain".
const entry = (rest: Record<string, unknown>) => ({ object: "instagram", entry: [{ id: "1784", time: 1764504000000, ...rest }] });
const message = (body: Record<string, unknown>, from = "6100", to = "1784") =>
  entry({ messaging: [{ sender: { id: from }, recipient: { id: to }, timestamp: 1764504000123, message: { mid: "m1", ...body } }] });

it("reads a plain message, with its time in milliseconds", () => {
  expect(readWebhook(message({ text: "omg where is this??" }))).toEqual([
    {
      type: "message",
      accountId: "1784",
      messageId: "m1",
      senderId: "6100",
      recipientId: "1784",
      sentAt: new Date(1764504000123),
      echo: false,
      deleted: false,
      text: "omg where is this??",
      story: null,
      share: null,
    },
  ]);
});

it("reads a story reply, a shared post and a shared Reel", () => {
  const [story] = readWebhook(message({ text: "dog ok?", reply_to: { story: { url: "https://cdn/s.jpg", id: "179" } } }));
  expect(story).toMatchObject({ type: "message", story: { id: "179", url: "https://cdn/s.jpg" }, share: null });

  const [post] = readWebhook(
    message({ attachments: [{ type: "ig_post", payload: { ig_post_media_id: "1813", title: "Rooftop @hotelalma", url: "https://lookaside/x" } }] }),
  );
  expect(post).toMatchObject({ text: null, share: { postId: "1813", caption: "Rooftop @hotelalma", url: "https://lookaside/x" } });

  const [reel] = readWebhook(message({ attachments: [{ type: "ig_reel", payload: { reel_video_id: 9876, title: "Porto!", url: "u" } }] }));
  expect(reel).toMatchObject({ share: { postId: "9876", caption: "Porto!" } });

  // A photo the follower sent isn't a share.
  const [photo] = readWebhook(message({ attachments: [{ type: "image", payload: { url: "u" } }] }));
  expect(photo).toMatchObject({ share: null, text: null });
});

it("reads echoes and deleted messages", () => {
  expect(readWebhook(message({ text: "hi", is_echo: true }, "1784", "6100"))[0]).toMatchObject({ echo: true, senderId: "1784", recipientId: "6100" });
  expect(readWebhook(message({ is_deleted: true }))[0]).toMatchObject({ deleted: true });
});

it("reads comments with or without the changes list, by id or comment_id, with times in seconds", () => {
  const value = { from: { id: "6100", username: "maria.lx" }, text: "where is this?", media: { id: "1800", media_product_type: "FEED" } };
  const expected = {
    type: "comment",
    accountId: "1784",
    commentId: "c1",
    parentId: null,
    postId: "1800",
    from: { id: "6100", username: "maria.lx" },
    text: "where is this?",
  };
  expect(readWebhook(entry({ changes: [{ field: "comments", value: { id: "c1", ...value } }] }))).toEqual([
    { ...expected, sentAt: new Date(1764504000000) },
  ]);
  expect(readWebhook(entry({ field: "comments", value: { comment_id: "c1", ...value, timestamp: 1764504000 } }))).toEqual([
    { ...expected, sentAt: new Date(1764504000000) },
  ]);
  expect(readWebhook(entry({ changes: [{ field: "comments", value: { id: "c2", parent_id: "c1", ...value } }] }))[0]).toMatchObject({
    parentId: "c1",
  });
});

it("takes a body wrapped in an array, and leaves out everything else", () => {
  expect(readWebhook([message({ text: "a" }), message({ text: "b" })]).map((e) => e.type === "message" && e.text)).toEqual(["a", "b"]);
  expect(readWebhook(entry({ messaging: [{ sender: { id: "6100" }, recipient: { id: "1784" }, read: { mid: "m1" } }] }))).toEqual([]);
  expect(readWebhook(entry({ changes: [{ field: "mentions", value: {} }] }))).toEqual([]);
  expect(readWebhook({ object: "page", entry: [] })).toEqual([]);
  expect(readWebhook("nonsense")).toEqual([]);
});

it("reads Unified Login's shapes: a list, comments by comment_id with times in seconds, and a share with only its address", () => {
  const body = [
    {
      object: "instagram",
      entry: [
        {
          id: "1784",
          time: 1764504000,
          changes: [
            {
              field: "comments",
              value: { from: { id: "6100", username: "maria.lx" }, comment_id: "c2", parent_id: "c1", text: "where?", media: { id: "1800" } },
            },
            { field: "mentions", value: { comment_id: "c9", media_id: "1999" } },
          ],
        },
      ],
    },
  ];
  expect(readWebhook(body)).toEqual([
    {
      type: "comment",
      accountId: "1784",
      commentId: "c2",
      parentId: "c1",
      postId: "1800",
      from: { id: "6100", username: "maria.lx" },
      text: "where?",
      sentAt: new Date(1764504000000),
    },
  ]);

  const url = "https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=18139494541428835&signature=abc";
  const [share] = readWebhook([message({ attachments: [{ type: "share", payload: { url } }] })]);
  expect(share).toMatchObject({ share: { postId: "18139494541428835", caption: null, url } });
  const [unknown] = readWebhook(message({ attachments: [{ type: "share", payload: { url: "https://cdn.test/x.jpg" } }] }));
  expect(unknown).toMatchObject({ share: { postId: null } });
});

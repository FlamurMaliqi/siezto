import { randomUUID } from "node:crypto";
import { createPostmarkMailbox } from "@/lib/email-copies/postmark";

// A pretend Postmark inbound server, following Postmark's docs (sources in
// docs/booking-email-copies.md): it receives emails, builds the JSON Postmark
// posts to the webhook, and answers the two messages API calls Creator Links
// uses. Tests call `handle` directly.

// Only for this fake, never for a real Postmark.
export const fakePostmarkServer = {
  inboundAddress: "fake1a2b3c@inbound.postmarkapp.com",
  serverToken: "fake-server-token",
  webhookPassword: "fake-webhook-password",
};

type Address = { Email: string; Name: string; MailboxHash: string };

export type FakeInboundMessage = {
  From: string;
  FromName: string;
  FromFull: Address;
  To: string;
  ToFull: Address[];
  Cc: string;
  CcFull: Address[];
  OriginalRecipient: string;
  ReplyTo: string;
  Subject: string;
  MessageID: string;
  Date: string;
  MailboxHash: string;
  TextBody: string;
  HtmlBody: string;
  StrippedTextReply: string;
  Tag: string;
  Headers: { Name: string; Value: string }[];
  Attachments: [];
};

type Kept = { message: FakeInboundMessage; receivedAt: number; status: "processed" | "failed" };

export function createFakePostmark(options: { now?: () => number } = {}) {
  const now = options.now ?? Date.now;
  const kept: Kept[] = [];

  function json(body: unknown, status = 200) {
    return Response.json(body, { status });
  }

  return {
    kept,

    // A booking email to the guest, with `recipient` (our address) copied
    // in. A failed one is how Postmark keeps an email whose webhook failed.
    receive(
      email: { from: string; guest: string; subject: string; text?: string; html?: string },
      recipient: string,
      status: Kept["status"] = "processed",
    ): FakeInboundMessage {
      const [, fromName = "", fromEmail = email.from] = /^(.*?)\s*<([^>]+)>$/.exec(email.from) ?? [];
      const hash = /\+([^@]+)@/.exec(recipient)?.[1] ?? "";
      const message: FakeInboundMessage = {
        From: fromEmail,
        FromName: fromName,
        FromFull: { Email: fromEmail, Name: fromName, MailboxHash: "" },
        To: email.guest,
        ToFull: [{ Email: email.guest, Name: "", MailboxHash: "" }],
        Cc: recipient,
        CcFull: [{ Email: recipient, Name: "", MailboxHash: hash }],
        OriginalRecipient: recipient,
        ReplyTo: "",
        Subject: email.subject,
        MessageID: randomUUID(),
        Date: new Date(now()).toUTCString(),
        MailboxHash: hash,
        TextBody: email.text ?? "",
        HtmlBody: email.html ?? "",
        StrippedTextReply: "",
        Tag: "",
        Headers: [{ Name: "X-Spam-Status", Value: "No" }],
        Attachments: [],
      };
      kept.push({ message, receivedAt: now(), status });
      return message;
    },

    // What Postmark posts to the webhook address https://postmark:PASSWORD@<site>/webhooks/email.
    webhookRequest(message: FakeInboundMessage, password = fakePostmarkServer.webhookPassword) {
      return new Request("https://creator-links.test/webhooks/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Basic ${Buffer.from(`postmark:${password}`).toString("base64")}`,
        },
        body: JSON.stringify(message),
      });
    },

    async handle(request: Request): Promise<Response> {
      if (request.headers.get("x-postmark-server-token") !== fakePostmarkServer.serverToken) {
        return json({ ErrorCode: 10, Message: "Bad or missing Server API token." }, 401);
      }
      const url = new URL(request.url);
      const details = /^\/messages\/inbound\/([^/]+)\/details$/.exec(url.pathname);
      if (request.method === "GET" && details) {
        const found = kept.find((item) => item.message.MessageID === decodeURIComponent(details[1]));
        if (!found) return json({ ErrorCode: 701, Message: "This message was not found." }, 422);
        return json({ ...found.message, Status: found.status });
      }
      if (request.method === "GET" && url.pathname === "/messages/inbound") {
        const count = Number(url.searchParams.get("count"));
        const offset = Number(url.searchParams.get("offset"));
        if (!(count >= 1 && count <= 500 && offset >= 0 && count + offset <= 10_000)) {
          return json({ ErrorCode: 600, Message: "Count and offset are out of range." }, 422);
        }
        const status = url.searchParams.get("status") ?? "processed";
        const fromDate = url.searchParams.get("fromdate");
        const matching = kept
          .filter((item) => item.status === status && (!fromDate || eastern(item.receivedAt) >= fromDate))
          .sort((a, b) => b.receivedAt - a.receivedAt);
        return json({
          TotalCount: matching.length,
          InboundMessages: matching.slice(offset, offset + count).map(({ message, status }) => {
            const { TextBody, HtmlBody, StrippedTextReply, Headers, ...summary } = message;
            return { ...summary, Status: status };
          }),
        });
      }
      return json({ ErrorCode: 404, Message: "Not found." }, 404);
    },
  };
}

// The real Postmark mailbox, talking to a pretend Postmark, for tests.
export function pretendPostmark(options: { now?: () => number; webhookPassword?: string | null } = {}) {
  const fake = createFakePostmark(options);
  const mailbox = createPostmarkMailbox({
    ...fakePostmarkServer,
    webhookPassword: options.webhookPassword === undefined ? fakePostmarkServer.webhookPassword : options.webhookPassword,
    apiUrl: "https://api.postmark.test",
    fetch: (url, init) => fake.handle(new Request(url, init)),
  });
  return { fake, mailbox };
}

// Postmark's API reads dates in US Eastern Time: "2026-11-19T10:00:00".
function eastern(time: number) {
  return new Date(time).toLocaleString("sv-SE", { timeZone: "America/New_York" }).replace(" ", "T");
}

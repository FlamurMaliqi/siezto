import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { type Mailbox, MailboxError, type ReceivedEmail } from "./mailbox";

// Postmark's inbound email. Every Postmark server has an inbound address like
// 1a2b3c@inbound.postmarkapp.com, with no domain of our own. Mail to
// 1a2b3c+TOKEN@inbound.postmarkapp.com lands there too, which tells hotels
// apart. Postmark posts each email to the webhook address as JSON, and keeps
// it for the messages API, 45 days by default. Sources are in
// docs/booking-email-copies.md.

export type PostmarkSettings = {
  // The server's inbound address, like 1a2b3c@inbound.postmarkapp.com.
  inboundAddress: string;
  // The server's API token, for fetching emails.
  serverToken: string | null;
  // The password in the webhook address set in Postmark.
  webhookPassword: string | null;
  apiUrl?: string;
  // Tests hand requests to a pretend Postmark instead.
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
};

const pageSize = 500;
// Postmark answers at most this many emails per search, pages included.
const searchLimit = 10_000;

const addressSchema = z.object({ Email: z.string() });

const messageSchema = z.object({
  MessageID: z.string().min(1),
  From: z.string().nullish(),
  FromName: z.string().nullish(),
  To: z.string().nullish(),
  ToFull: z.array(addressSchema).nullish(),
  CcFull: z.array(addressSchema).nullish(),
  BccFull: z.array(addressSchema).nullish(),
  OriginalRecipient: z.string().nullish(),
  MailboxHash: z.string().nullish(),
  Subject: z.string().nullish(),
  Date: z.string().nullish(),
  TextBody: z.string().nullish(),
  HtmlBody: z.string().nullish(),
});
type Message = z.infer<typeof messageSchema>;

// The docs' example names the list InboundMessages, their table Messages.
const searchSchema = z.object({
  TotalCount: z.number(),
  InboundMessages: z.array(messageSchema).nullish(),
  Messages: z.array(messageSchema).nullish(),
});

export function createPostmarkMailbox(settings: PostmarkSettings): Mailbox {
  const inbox = splitAddress(settings.inboundAddress);
  if (!inbox) throw new Error("POSTMARK_INBOUND_ADDRESS has to be an address like 1a2b3c@inbound.postmarkapp.com.");
  const apiUrl = (settings.apiUrl || "https://api.postmarkapp.com").replace(/\/+$/, "");
  const send = settings.fetch ?? ((url, init) => fetch(url, init));

  // The token in one of the addresses, if it's our inbound address with a +.
  function tokenOf(message: Message): string | null {
    const addresses = [
      message.OriginalRecipient,
      ...[message.ToFull, message.CcFull, message.BccFull].flatMap((list) => list?.map((item) => item.Email) ?? []),
    ];
    for (const address of addresses) {
      const parts = address ? splitAddress(address) : null;
      if (parts?.tag && parts.mailbox === inbox?.mailbox && parts.domain === inbox.domain) return parts.tag;
    }
    return message.MailboxHash?.trim().toLowerCase() || null;
  }

  function toReceived(message: Message): ReceivedEmail {
    return {
      id: message.MessageID,
      token: tokenOf(message),
      from: message.FromName && message.From ? `${message.FromName} <${message.From}>` : (message.From ?? ""),
      to: message.To ?? "",
      subject: message.Subject ?? "",
      sentAt: message.Date ?? "",
      text: message.TextBody ?? "",
      html: message.HtmlBody ?? "",
    };
  }

  async function get(path: string): Promise<unknown> {
    if (!settings.serverToken) throw new MailboxError("Set POSTMARK_SERVER_TOKEN to fetch emails from Postmark.");
    let response: Response;
    try {
      response = await send(`${apiUrl}${path}`, {
        headers: { accept: "application/json", "x-postmark-server-token": settings.serverToken },
      });
    } catch {
      throw new MailboxError("Postmark can't be reached right now. Try again later.");
    }
    if (response.status === 401) throw new MailboxError("Postmark refused the server token in POSTMARK_SERVER_TOKEN.");
    if (!response.ok) throw new MailboxError(`Postmark answered with error ${response.status}. Try again later.`);
    return response.json();
  }

  return {
    name: "postmark",

    addressFor(token) {
      return `${inbox.mailbox}+${token}@${inbox.domain}`;
    },

    // Postmark can't sign its webhooks; it sends the user name and password
    // in the webhook address instead (https://postmark:PASSWORD@...).
    async readWebhook(request) {
      if (!settings.webhookPassword || !hasPassword(request.headers.get("authorization"), settings.webhookPassword)) {
        return null;
      }
      const message = messageSchema.safeParse(await request.json().catch(() => null));
      if (!message.success) throw new MailboxError("That isn't an inbound email from Postmark.");
      return toReceived(message.data);
    },

    // Emails whose webhook failed are kept as "failed", the rest as "processed".
    async listSince(since) {
      const found = new Map<string, string | null>();
      for (const status of ["processed", "failed"]) {
        for (let offset = 0; ; offset += pageSize) {
          const query = new URLSearchParams({ count: String(pageSize), offset: String(offset), status });
          if (since) query.set("fromdate", easternTime(since));
          const page = searchSchema.safeParse(await get(`/messages/inbound?${query}`));
          if (!page.success) throw new MailboxError("Postmark's list of emails looks different than expected.");
          if (page.data.TotalCount > searchLimit) {
            throw new MailboxError("Postmark has more than 10,000 emails since the last fetch. Fetch a shorter time.");
          }
          for (const message of page.data.InboundMessages ?? page.data.Messages ?? []) {
            found.set(message.MessageID, tokenOf(message));
          }
          if (offset + pageSize >= page.data.TotalCount) break;
        }
      }
      return [...found].map(([id, token]) => ({ id, token }));
    },

    async fetch(id) {
      const message = messageSchema.safeParse(await get(`/messages/inbound/${encodeURIComponent(id)}/details`));
      if (!message.success) throw new MailboxError("Postmark's email looks different than expected.");
      return toReceived(message.data);
    },
  };
}

// Postmark reads the search dates in US Eastern Time, like 2026-11-19T10:00:00.
export function easternTime(date: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

// "Inbox <1a2b3c+Tok@Inbound.Postmarkapp.com>" → mailbox 1a2b3c, tag tok, domain inbound.postmarkapp.com.
function splitAddress(input: string) {
  const address = /<([^>]*)>/.exec(input)?.[1] ?? input;
  const match = /^\s*([^\s@+<>"]+)(?:\+([^\s@<>"]*))?@([^\s@<>"]+)\s*$/.exec(address);
  if (!match) return null;
  return { mailbox: match[1].toLowerCase(), tag: match[2]?.toLowerCase() || null, domain: match[3].toLowerCase() };
}

// Basic auth with any user name. Comparing hashes takes the same time
// however much of the password is right.
function hasPassword(header: string | null, password: string): boolean {
  if (!header?.startsWith("Basic ")) return false;
  const credentials = Buffer.from(header.slice("Basic ".length), "base64").toString("utf8");
  const given = credentials.slice(credentials.indexOf(":") + 1);
  const hash = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(hash(given), hash(password));
}

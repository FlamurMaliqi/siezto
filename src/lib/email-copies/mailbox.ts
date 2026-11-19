// The email service that receives the booking emails hotels copy to
// Creator Links. Creator Links only talks to it through this, so the service
// can change later. One mailbox serves every hotel: each hotel copies its
// emails to the mailbox's address with its own token after a +.

// An email as received.
export type ReceivedEmail = {
  // The email service's id for it.
  id: string;
  // The token in the address it was sent to, or null without one.
  token: string | null;
  from: string;
  to: string;
  subject: string;
  // The email's own Date line, as written.
  sentAt: string;
  text: string;
  html: string;
};

export type Mailbox = {
  // A short name, like "postmark".
  name: string;
  // The address a hotel copies its booking emails to.
  addressFor(token: string): string;
  // Reads an email the service posted to the webhook address. Null when the
  // request doesn't come from the service.
  readWebhook(request: Request): Promise<ReceivedEmail | null>;
  // The ids and tokens of the emails received since then, or of every email
  // the service still keeps.
  listSince(since: Date | null): Promise<{ id: string; token: string | null }[]>;
  fetch(id: string): Promise<ReceivedEmail>;
};

// A problem with the email service, safe to show in the admin as is.
export class MailboxError extends Error {}

import { describe, expect, it } from "vitest";
import { fakePostmarkServer, pretendPostmark } from "@/dev/fake-postmark";
import { sampleEmails } from "@/dev/sample-booking-emails";
import { MailboxError } from "./mailbox";
import { createPostmarkMailbox, easternTime } from "./postmark";

const day = 24 * 60 * 60 * 1000;

describe("the Postmark mailbox", () => {
  it("gives each hotel's token its own address on the server's inbound address", () => {
    const { mailbox } = pretendPostmark();
    expect(mailbox.addressFor("k3x9")).toBe("fake1a2b3c+k3x9@inbound.postmarkapp.com");
  });

  it("reads an email posted to the webhook with the right password, and only then", async () => {
    const { fake, mailbox } = pretendPostmark();
    const message = fake.receive(sampleEmails.cloudbedsBooking, mailbox.addressFor("k3x9"));

    expect(await mailbox.readWebhook(fake.webhookRequest(message))).toEqual({
      id: message.MessageID,
      token: "k3x9",
      from: "Seehof Lodge <reservations@example-cloudbeds.com>",
      to: "chris.miller@example.com",
      subject: sampleEmails.cloudbedsBooking.subject,
      sentAt: message.Date,
      text: sampleEmails.cloudbedsBooking.text,
      html: "",
    });
    expect(await mailbox.readWebhook(fake.webhookRequest(message, "wrong"))).toBeNull();
    const open = pretendPostmark({ webhookPassword: null });
    expect(await open.mailbox.readWebhook(fake.webhookRequest(message))).toBeNull();
  });

  it("finds the hotel's token in our copied-in address, not in the guest's", async () => {
    const { fake, mailbox } = pretendPostmark();
    const message = fake.receive(
      { ...sampleEmails.cloudbedsBooking, guest: "chris+travel@example.com" },
      "Bookings <FAKE1A2B3C+K3X9@inbound.postmarkapp.com>",
    );
    const email = await mailbox.readWebhook(
      fake.webhookRequest({ ...message, OriginalRecipient: "", MailboxHash: "travel" }),
    );
    expect(email?.token).toBe("k3x9");
  });

  it("refuses a webhook post that isn't an email", async () => {
    const { fake, mailbox } = pretendPostmark();
    const message = fake.receive(sampleEmails.cloudbedsBooking, mailbox.addressFor("k3x9"));
    const request = fake.webhookRequest(message);
    const broken = new Request(request.url, { method: "POST", headers: request.headers, body: "{}" });
    await expect(mailbox.readWebhook(broken)).rejects.toBeInstanceOf(MailboxError);
  });

  it("lists the emails since a time, page by page, also the ones whose webhook failed", async () => {
    const clock = { now: Date.now() - 5 * day };
    const { fake, mailbox } = pretendPostmark({ now: () => clock.now });
    const old = fake.receive(sampleEmails.siteMinderBooking, mailbox.addressFor("old"));
    clock.now = Date.now();
    const recent = Array.from({ length: 502 }, () => fake.receive(sampleEmails.siteMinderBooking, mailbox.addressFor("new")));
    const failed = fake.receive(sampleEmails.cloudbedsBooking, mailbox.addressFor("new"), "failed");

    const since = await mailbox.listSince(new Date(Date.now() - day));
    expect(since).toHaveLength(503);
    expect(since.map((email) => email.id)).toEqual(expect.arrayContaining([recent[0].MessageID, failed.MessageID]));
    expect(since.every((email) => email.token === "new")).toBe(true);
    expect((await mailbox.listSince(null)).map((email) => email.id)).toContain(old.MessageID);
  });

  it("fetches one email", async () => {
    const { fake, mailbox } = pretendPostmark();
    const message = fake.receive(sampleEmails.siteMinderBooking, mailbox.addressFor("k3x9"));
    expect(await mailbox.fetch(message.MessageID)).toMatchObject({
      id: message.MessageID,
      token: "k3x9",
      html: sampleEmails.siteMinderBooking.html,
    });
  });

  it("says what's wrong when Postmark refuses or isn't set up", async () => {
    const { fake } = pretendPostmark();
    const wrongToken = createPostmarkMailbox({
      ...fakePostmarkServer,
      serverToken: "wrong",
      fetch: (url, init) => fake.handle(new Request(url, init)),
    });
    await expect(wrongToken.listSince(null)).rejects.toThrow("Postmark refused the server token");
    const noToken = createPostmarkMailbox({ ...fakePostmarkServer, serverToken: null });
    await expect(noToken.listSince(null)).rejects.toThrow("Set POSTMARK_SERVER_TOKEN");
  });
});

describe("easternTime", () => {
  it("writes a time the way Postmark's search reads it, in US Eastern Time", () => {
    expect(easternTime(new Date("2026-11-19T15:00:00Z"))).toBe("2026-11-19T10:00:00");
    expect(easternTime(new Date("2026-07-01T03:30:05Z"))).toBe("2026-06-30T23:30:05");
  });
});

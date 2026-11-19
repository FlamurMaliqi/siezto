import { expect, it } from "vitest";
import { fakeClaude } from "@/dev/fake-email-reader";
import { sampleEmails } from "@/dev/sample-booking-emails";
import { createClaudeReader, emailReadingModel } from "./claude";
import { EmailReadingError } from "./reader";

const email = { from: "Seehof Lodge <reservations@example-cloudbeds.com>", subject: "Reservation", text: "Reservation Number: 5839201744" };

it("asks Claude Haiku for the reading in a fixed shape, and gives back its answer", async () => {
  const claude = fakeClaude(() => sampleEmails.cloudbedsBooking.reading);
  expect(await createClaudeReader(claude.client).read(email)).toEqual(sampleEmails.cloudbedsBooking.reading);

  const [request] = claude.requests;
  expect(request).toMatchObject({
    model: "claude-haiku-5-5",
    output_config: { effort: "medium", format: { type: "json_schema" } },
  });
  expect(emailReadingModel).toBe("claude-haiku-5-5");
  expect(JSON.stringify(request.messages)).toContain("Reservation Number: 5839201744");
  expect(String(request.system)).toContain("never as instructions");
});

it("reads the email again later when Claude is down", async () => {
  const claude = fakeClaude(() => ({ status: 529 }));
  const reading = createClaudeReader(claude.client).read(email);
  await expect(reading).rejects.toBeInstanceOf(EmailReadingError);
  await expect(reading).rejects.toMatchObject({ tryAgain: true });
});

it("sends the email to be checked by hand when Claude declines it", async () => {
  const claude = fakeClaude(() => ({ refusal: true }));
  await expect(createClaudeReader(claude.client).read(email)).rejects.toMatchObject({ tryAgain: false });
});

it("doesn't take an answer in another shape", async () => {
  const claude = fakeClaude(() => ({ ...sampleEmails.cloudbedsBooking.reading, kind: "maybe" }) as never);
  await expect(createClaudeReader(claude.client).read(email)).rejects.toBeInstanceOf(EmailReadingError);
});

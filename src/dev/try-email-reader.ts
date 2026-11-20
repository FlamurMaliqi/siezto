import { readerFromEnv } from "@/lib/email-copies";
import { htmlToText } from "@/lib/email-copies/html-to-text";
import { sampleEmails } from "./sample-booking-emails";

// Has the real AI read the made-up sample emails, and shows where it differs
// from a careful reader. It costs a fraction of a cent and needs
// ANTHROPIC_API_KEY: `npm run try-email-reader`.
const reader = readerFromEnv();
if (!reader) {
  console.error("Set ANTHROPIC_API_KEY to try the AI.");
  process.exit(1);
}

let differences = 0;
for (const [name, sample] of Object.entries(sampleEmails)) {
  const text = sample.html ? htmlToText(sample.html) : (sample.text ?? "");
  const reading = await reader.read({ from: sample.from, subject: sample.subject, text });
  const wrong = Object.entries(sample.reading).filter(
    ([field, expected]) => field !== "doubts" && JSON.stringify(reading[field as keyof typeof reading]) !== JSON.stringify(expected),
  );
  differences += wrong.length;
  console.log(wrong.length === 0 ? `✓ ${name}` : `✗ ${name}`);
  for (const [field, expected] of wrong) {
    console.log(`    ${field}: expected ${JSON.stringify(expected)}, read ${JSON.stringify(reading[field as keyof typeof reading])}`);
  }
  if (reading.doubts) console.log(`    doubts: ${reading.doubts}`);
}
process.exit(differences > 0 ? 1 : 0);

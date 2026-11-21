import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";

// Booking system credentials are stored encrypted with CREDENTIALS_KEY, a
// long random text. Only the laptop database may go without one: it uses a
// fixed key, like the admin that's open under `npm run dev`.
function key(): Buffer {
  const secret = process.env.CREDENTIALS_KEY;
  if (!secret && (process.env.DATABASE_URL || process.env.NODE_ENV === "production")) {
    throw new Error("Set CREDENTIALS_KEY to store booking system credentials and hotels' sign-in codes.");
  }
  return createHash("sha256")
    .update(secret || "creator-links-laptop")
    .digest();
}

// AES-256-GCM: the stored text is the nonce, the tag and the encrypted text.
export function encrypt(text: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  const encrypted = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString("base64");
}

export function decrypt(stored: string): string {
  const data = Buffer.from(stored, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
}

// A hash only this server can make, for short secrets like a 6-digit code:
// without the key, a copy of the database can't be used to try every code.
export function keyedHash(text: string): string {
  return createHmac("sha256", key()).update(text, "utf8").digest("base64url");
}

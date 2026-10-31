import { afterEach, expect, it } from "vitest";
import { decrypt, encrypt } from "./secrets";

afterEach(() => {
  delete process.env.DATABASE_URL;
  delete process.env.CREDENTIALS_KEY;
});

it("reads back what it encrypted, and nothing else", () => {
  const stored = encrypt('{"refreshToken":"r-1"}');

  expect(stored).not.toContain("r-1");
  expect(encrypt('{"refreshToken":"r-1"}')).not.toBe(stored);
  expect(decrypt(stored)).toBe('{"refreshToken":"r-1"}');
  const tampered = Buffer.from(stored, "base64");
  tampered[tampered.length - 1] ^= 1;
  expect(() => decrypt(tampered.toString("base64"))).toThrow();
});

it("needs CREDENTIALS_KEY with a real database", () => {
  process.env.DATABASE_URL = "postgres://example";
  expect(() => encrypt("x")).toThrow("Set CREDENTIALS_KEY");

  process.env.CREDENTIALS_KEY = "a long random text";
  const stored = encrypt("x");
  expect(decrypt(stored)).toBe("x");
  process.env.CREDENTIALS_KEY = "another key";
  expect(() => decrypt(stored)).toThrow();
});

const wordsWithDashes = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Paths the app uses itself, so no creator's link can take them.
const reservedSlugs = new Set(["admin", "api", "hotel", "creator", "privacy"]);

// "@Mia" → "mia". Handles go into links and codes.
export function normalizeHandle(input: string): string | null {
  const handle = input.trim().toLowerCase().replace(/^@/, "");
  return handle.length >= 2 && handle.length <= 30 && wordsWithDashes.test(handle) ? handle : null;
}

// " mia10 " → "MIA10". Booking systems compare codes in capitals.
export function normalizeCode(input: string): string | null {
  const code = input.trim().toUpperCase();
  return /^[A-Z0-9]{3,20}$/.test(code) ? code : null;
}

export function normalizeSlug(input: string): string | null {
  const slug = input.trim().toLowerCase();
  return slug.length <= 60 && wordsWithDashes.test(slug) && !reservedSlugs.has(slug) ? slug : null;
}

// "mia" at a hotel that gives 10% off → "MIA10".
export function suggestCode(handle: string, discountPercent: number): string {
  const suffix = String(discountPercent);
  return handle.replace(/[^a-z0-9]/g, "").toUpperCase().slice(0, 20 - suffix.length) + suffix;
}

// "mia" at "Hôtel Alpina" → "mia-hotel-alpina".
export function suggestSlug(handle: string, hotelName: string): string {
  const hotel = hotelName
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${handle}-${hotel}`.slice(0, 60).replace(/-+$/, "");
}

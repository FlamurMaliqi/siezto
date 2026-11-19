import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { type Connection, type SystemSignature, systemSignatures } from "./systems";

// Finds a hotel's booking system from its website: opens the home page, looks
// at its Book button and booking links, and follows them as far as needed to
// recognise the booking page. Nothing here is about one booking system; what
// each one looks like is in systems.ts.
//
// It's polite to hotel websites: it only runs when someone asks about one
// hotel, makes a few requests at most, waits a few seconds for each, and
// says who it is. It never fetches a booking system's own page when the
// address alone gives it away.

export type Confidence = "high" | "medium" | "low";

export type Finding = {
  // The website as it was opened, like https://hotel-alpina.ch/.
  website: string;
  // The booking system, or null when it wasn't recognised.
  system: { id: string; label: string } | null;
  bookingPageUrl: string | null;
  // The booking page's address with {code} where its discount code goes, or
  // null when the address has no place for one and the guest types it in.
  bookingPageWithCode: string | null;
  confidence: Confidence;
  // How Creator Links hears about bookings from this system today, and
  // whether its app takes over once the system approves it.
  connects: Connection;
  later: "app" | null;
  // What the finder saw, in plain words, for the admin.
  clues: string[];
  // Every address it requested, in order.
  requested: string[];
  // Why the finder couldn't look, when it couldn't.
  problem: string | null;
};

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export const userAgent = "CreatorLinksBookingFinder/1.0 (looks up one hotel's booking page when the hotel asks)";

const limits = {
  // Requests for one website in total, redirects included.
  requests: 6,
  // Pages opened in total, the home page included.
  pages: 3,
  redirectsPerPage: 3,
  timeoutMs: 5000,
  // Only the start of a very long page is read.
  bytes: 1_500_000,
};

// Words on a Book button or in a booking link's address, in the languages of
// the first hotels. "\b" keeps "facebook" out.
const bookWords =
  /\b(book|booking|book now|reserv\w*|réserv\w*|buchen|buchung\w*|jetzt buchen|prenot\w*|boek\w*|rezerv\w*|availability|verfügbarkeit|disponibilit\w*)\b/i;

// Sites a hotel links to that aren't its own booking page.
const elsewhere =
  /(^|\.)(booking\.com|expedia\.\w+|hotels\.com|airbnb\.\w+|agoda\.com|trivago\.\w+|tripadvisor\.\w+|google\.\w+|facebook\.com|instagram\.com|twitter\.com|x\.com|youtube\.com|linkedin\.com|tiktok\.com|pinterest\.\w+|wa\.me|whatsapp\.com)$/i;

// Tracking parameters dropped from the booking page's address.
const trackingParam = /^(utm_\w+|gclid|fbclid|msclkid|_ga|_gl)$/i;

// A booking system seen on the way, and how strongly.
type Sighting = {
  system: SystemSignature;
  // 3: a booking page's address. 2: its widget on a page the Book button led
  // to. 1: its widget on the home page only.
  strength: 1 | 2 | 3;
  bookingPage: URL | null;
};

// A link, form or frame on a page, or an address written in its code.
type Ref = { url: URL; booky: boolean; frame: boolean };

export async function findBookingSystem(website: string, options: { fetch?: Fetcher } = {}): Promise<Finding> {
  const start = websiteUrl(website);
  if (!start) {
    return unfound(website.trim(), [], [], "Enter the hotel's website, like hotel-alpina.ch.");
  }

  const visitor = new Visitor(options.fetch ?? politeFetch);
  const clues: string[] = [];
  const sightings: Sighting[] = [];
  // Book links seen, in the order they're worth trying.
  const toFollow: URL[] = [];
  // Addresses already opened or queued, without the part after #.
  const seen = new Set<string>([withoutHash(start)]);
  let firstBookLink: URL | null = null;

  const look = (url: URL, from: "start" | "followed") => {
    const system = systemAt(url);
    if (system) {
      sightings.push({ system, strength: 3, bookingPage: url });
      clues.push(`${from === "start" ? "The website" : "The Book button"} leads to ${system.label}'s booking page: ${url.href}`);
    }
    return system;
  };

  let pages = 0;
  let next: URL | undefined = start;
  while (next && pages < limits.pages && !visitor.spent()) {
    const from = pages === 0 ? "start" : "followed";
    const page = await visitor.open(next);
    pages++;
    if (page.problem) {
      if (from === "start") return unfound(start.href, clues, visitor.requested, page.problem);
      clues.push(page.problem);
    }
    if (page.url && look(page.url, from)) break;
    if (page.url) seen.add(withoutHash(page.url));
    if (!page.url || page.html === null) {
      next = toFollow.shift();
      continue;
    }

    // On a page the Book button led to, a system's code means this page is
    // the booking page.
    let marked = false;
    for (const system of systemSignatures) {
      if (!system.marks.some((mark) => mark.test(page.html!))) continue;
      sightings.push({ system, strength: from === "start" ? 1 : 2, bookingPage: from === "start" ? null : page.url });
      clues.push(`${from === "start" ? "The home page" : `The page ${page.url.href}`} has ${system.label}'s booking widget on it.`);
      marked = from === "followed";
    }

    const refs = refsOn(page.html, page.url);
    let foundAddress = false;
    for (const ref of refs) {
      const system = systemAt(ref.url);
      if (system) {
        sightings.push({ system, strength: 3, bookingPage: ref.url });
        if (!foundAddress) clues.push(`${describe(ref, page.url, start)} goes to ${system.label}'s booking page: ${ref.url.href}`);
        foundAddress = true;
        continue;
      }
      // Frames on a page the Book button led to are worth a look too.
      const worthFollowing = ref.booky || (ref.frame && from === "followed");
      if (!worthFollowing || seen.has(withoutHash(ref.url)) || !isPublic(ref.url) || elsewhere.test(ref.url.hostname)) continue;
      seen.add(withoutHash(ref.url));
      firstBookLink ??= ref.booky ? ref.url : null;
      toFollow.push(ref.url);
    }
    if (foundAddress || marked) break;
    next = toFollow.shift();
  }

  const best = pick(sightings);
  if (!best) {
    if (clues.length === 0) clues.push(firstBookLink ? "No booking system we know was on the website or behind its Book button." : "The website has no Book button we could follow.");
    const finding = unfound(start.href, clues, visitor.requested, null);
    return { ...finding, bookingPageUrl: firstBookLink ? clean(firstBookLink).href : null };
  }

  const others = new Set(sightings.filter((s) => s.strength === best.strength && s.system !== best.system).map((s) => s.system.label));
  if (others.size > 0) clues.push(`It also saw ${[...others].join(", ")}, so check this one by hand.`);
  const strengthConfidence: Record<Sighting["strength"], Confidence> = { 3: "high", 2: "medium", 1: "low" };
  const confidence: Confidence = others.size > 0 ? lower(strengthConfidence[best.strength]) : strengthConfidence[best.strength];
  const bookingPage = best.bookingPage ? clean(best.bookingPage) : firstBookLink ? clean(firstBookLink) : null;

  return {
    website: start.href,
    system: { id: best.system.id, label: best.system.label },
    bookingPageUrl: bookingPage?.href ?? null,
    bookingPageWithCode: bookingPage ? withCodeSlot(best.system, bookingPage) : null,
    confidence,
    connects: best.system.connects,
    later: best.system.later ?? null,
    clues,
    requested: visitor.requested,
    problem: null,
  };
}

// The strongest sighting. Among equals, the system seen most often, then the
// one seen first.
function pick(sightings: Sighting[]): Sighting | null {
  if (sightings.length === 0) return null;
  const strongest = Math.max(...sightings.map((s) => s.strength));
  const top = sightings.filter((s) => s.strength === strongest);
  const count = (s: Sighting) => top.filter((t) => t.system === s.system).length;
  return top.reduce((best, s) => (count(s) > count(best) ? s : best));
}

function lower(confidence: Confidence): Confidence {
  return confidence === "high" ? "medium" : "low";
}

function unfound(website: string, clues: string[], requested: string[], problem: string | null): Finding {
  return {
    website,
    system: null,
    bookingPageUrl: null,
    bookingPageWithCode: null,
    confidence: "low",
    connects: "by-hand",
    later: null,
    clues,
    requested,
    problem,
  };
}

function describe(ref: Ref, page: URL, start: URL): string {
  const where = page.href === start.href ? "the home page" : page.href;
  if (ref.frame) return `A booking frame on ${where}`;
  return ref.booky ? `A Book link on ${where}` : `An address on ${where}`;
}

// The booking system whose booking page this is, if any.
export function systemAt(url: URL): SystemSignature | null {
  const address = url.hostname + url.pathname + url.search;
  return systemSignatures.find((system) => system.bookingPages.some((pattern) => pattern.test(address))) ?? null;
}

// The booking page's address with {code} where the system takes a discount
// code. The rest of the address stays exactly as it was.
export function withCodeSlot(system: SystemSignature, bookingPage: URL): string | null {
  const place = systemAt(bookingPage) === system ? system.code : system.codeOnHotelSite;
  if (!place) return null;
  const path = place.path ? new URL(place.path, bookingPage).pathname : bookingPage.pathname;
  const query = place.path ? "" : bookingPage.search.slice(1);
  const hash = bookingPage.hash.slice(1);
  const settingsInHash = /=/.test(hash);
  const inHash = place.in === "hash" || (place.in === "query-or-hash" && settingsInHash);
  if (!inHash) {
    return `${bookingPage.origin}${path}?${withParam(query, place.param)}${hash ? `#${hash}` : ""}`;
  }
  // Settings after the # may follow a view's name, like #home?propertyId=1.
  const split = hash.indexOf("?");
  const [view, settings] = split >= 0 ? [hash.slice(0, split + 1), hash.slice(split + 1)] : settingsInHash || !hash ? ["", hash] : [`${hash}?`, ""];
  return `${bookingPage.origin}${path}${query ? `?${query}` : ""}#${view}${withParam(settings, place.param)}`;
}

function withParam(settings: string, param: string): string {
  const kept = settings.split("&").filter((pair) => pair !== "" && pair.split("=")[0].toLowerCase() !== param.toLowerCase());
  return [...kept, `${param}={code}`].join("&");
}

function withoutHash(url: URL): string {
  return url.origin + url.pathname + url.search;
}

function clean(url: URL): URL {
  const result = new URL(url);
  for (const name of [...result.searchParams.keys()]) {
    if (trackingParam.test(name)) result.searchParams.delete(name);
  }
  return result;
}

// What the person typed, as an address the finder may open.
function websiteUrl(input: string): URL | null {
  const text = input.trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    return isPublic(url) ? url : null;
  } catch {
    return null;
  }
}

// Only ordinary public websites: no other ports, no IP addresses, no names
// that only work inside a network.
export function isPublic(url: URL): boolean {
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.port !== "" || url.username !== "" || url.password !== "") return false;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) !== 0 || !host.includes(".")) return false;
  return !/\.(local|localhost|internal|intranet|lan|home|corp|arpa)$/i.test(host);
}

// Keeps count of requests and opens pages, following redirects by hand so
// each new address is checked first.
class Visitor {
  requested: string[] = [];
  constructor(private fetcher: Fetcher) {}

  spent(): boolean {
    return this.requested.length >= limits.requests;
  }

  async open(start: URL): Promise<{ url: URL | null; html: string | null; problem: string | null }> {
    let url = start;
    for (let hop = 0; hop <= limits.redirectsPerPage; hop++) {
      // A booking system's page is recognised from its address, so it isn't fetched.
      if (systemAt(url)) return { url, html: null, problem: null };
      if (!isPublic(url)) return { url: null, html: null, problem: `Skipped ${url.href}: not a public website.` };
      if (this.spent()) return { url, html: null, problem: null };

      this.requested.push(url.href);
      let response: Response;
      try {
        response = await this.fetcher(url.href, {
          redirect: "manual",
          headers: { "user-agent": userAgent, accept: "text/html,application/xhtml+xml" },
          signal: AbortSignal.timeout(limits.timeoutMs),
        });
      } catch {
        return { url: null, html: null, problem: `Couldn't open ${url.href}.` };
      }

      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel();
        try {
          url = new URL(location, url);
        } catch {
          return { url: null, html: null, problem: `${url.href} sent us to an address that doesn't work.` };
        }
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        return { url: null, html: null, problem: `${url.href} answered with an error (${response.status}).` };
      }
      const type = response.headers.get("content-type") ?? "text/html";
      if (!/html/i.test(type)) {
        await response.body?.cancel();
        return { url, html: null, problem: null };
      }
      try {
        return { url, html: await readStart(response), problem: null };
      } catch {
        return { url: null, html: null, problem: `${url.href} took too long to load.` };
      }
    }
    return { url: null, html: null, problem: `${start.href} redirects too many times.` };
  }
}

async function readStart(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  while (bytes < limits.bytes) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    text += decoder.decode(value, { stream: true });
  }
  await reader.cancel();
  return text;
}

// The links, forms and frames on a page, and every address written in its
// code, such as a booking widget's settings.
function refsOn(html: string, base: URL): Ref[] {
  const refs: Ref[] = [];
  const add = (raw: string | undefined, booky: boolean, frame: boolean) => {
    const value = raw ? decodeEntities(raw).trim() : "";
    if (!value || /^(#|mailto:|tel:|javascript:|data:)/i.test(value)) return;
    try {
      const url = new URL(value, base);
      if (url.protocol === "http:" || url.protocol === "https:") refs.push({ url, booky, frame });
    } catch {
      // Not an address.
    }
  };

  for (const [, attributes, inner] of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const attrs = attributesOf(attributes);
    const label = [textOf(inner), attrs.title, attrs["aria-label"], attrs.class, attrs.id].join(" ");
    const href = attrs.href;
    add(href, bookWords.test(label) || bookWords.test(pathOf(href)), false);
  }
  for (const [, attributes, inner] of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form\s*>/gi)) {
    const attrs = attributesOf(attributes);
    if (attrs.method && attrs.method.toLowerCase() !== "get") continue;
    let action: URL;
    try {
      action = new URL(decodeEntities(attrs.action ?? ""), base);
    } catch {
      continue;
    }
    // A booking form's hidden fields often say which hotel it is.
    for (const [, input] of inner.matchAll(/<input\b([^>]*)>/gi)) {
      const field = attributesOf(input);
      if (field.type?.toLowerCase() === "hidden" && field.name) action.searchParams.set(field.name, decodeEntities(field.value ?? ""));
    }
    const label = [textOf(inner.replace(/<(select|option)\b[\s\S]*?<\/\1>/gi, " ")), attrs.class, attrs.id].join(" ");
    add(action.href, bookWords.test(label) || bookWords.test(pathOf(attrs.action)), false);
  }
  for (const [, attributes] of html.matchAll(/<iframe\b([^>]*)>/gi)) {
    const attrs = attributesOf(attributes);
    add(attrs.src ?? attrs["data-src"], false, true);
  }
  // Addresses in scripts and other attributes, like a widget's settings or
  // window.open('…'). JSON writes slashes as \/.
  const code = decodeEntities(html).replace(/\\\//g, "/");
  for (const [found] of code.matchAll(/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}(?:[/?#][^\s"'<>`\\)]*)?/gi)) {
    add(found, false, false);
  }
  return refs;
}

function attributesOf(text: string): Record<string, string | undefined> {
  const attrs: Record<string, string> = {};
  for (const [, name, , double, single, bare] of text.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    attrs[name.toLowerCase()] = double ?? single ?? bare ?? "";
  }
  return attrs;
}

function pathOf(href: string | undefined): string {
  if (!href) return "";
  return href.replace(/^https?:\/\/[^/]+/i, "").replace(/[-_/.?=&]+/g, " ");
}

function textOf(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number(decimal)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

// The real internet, refusing names that point inside a network.
export const politeFetch: Fetcher = async (url, init) => {
  const addresses = await lookup(new URL(url).hostname, { all: true });
  if (addresses.length === 0 || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new Error("Not a public address");
  }
  return fetch(url, init);
};

export function isPrivateAddress(address: string): boolean {
  const mapped = address.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateAddress(mapped[1]);
  if (isIP(address) === 4) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  const v6 = address.toLowerCase();
  return v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || /^ff/.test(v6);
}

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// Opening a hotel's own website carefully, for the booking-system finder and
// the fact sheet: public websites only, checked again after a DNS lookup,
// redirects followed by hand so each new address is checked first, a few
// seconds for each request, a cap on requests, and only the start of a very
// long page.

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export type VisitLimits = {
  // Requests for one website in total, redirects included.
  requests: number;
  redirectsPerPage: number;
  timeoutMs: number;
  // Only the start of a very long page is read.
  bytes: number;
};

// A page as opened: where it ended up after redirects, its HTML, and why it
// couldn't be opened, if it couldn't.
export type Visit = { url: URL | null; html: string | null; problem: string | null };

// Keeps count of requests and opens pages, following redirects by hand so
// each new address is checked first.
export class Visitor {
  requested: string[] = [];
  constructor(
    private fetcher: Fetcher,
    private settings: {
      limits: VisitLimits;
      userAgent: string;
      // An address that isn't fetched: it's given back without its HTML.
      skip?: (url: URL) => boolean;
    },
  ) {}

  spent(): boolean {
    return this.requested.length >= this.settings.limits.requests;
  }

  async open(start: URL): Promise<Visit> {
    const { limits, userAgent, skip } = this.settings;
    let url = start;
    for (let hop = 0; hop <= limits.redirectsPerPage; hop++) {
      if (skip?.(url)) return { url, html: null, problem: null };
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
        return { url, html: await readStart(response, limits.bytes), problem: null };
      } catch {
        return { url: null, html: null, problem: `${url.href} took too long to load.` };
      }
    }
    return { url: null, html: null, problem: `${start.href} redirects too many times.` };
  }
}

async function readStart(response: Response, limit: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  while (bytes < limit) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    text += decoder.decode(value, { stream: true });
  }
  await reader.cancel();
  return text;
}

// What the person typed, as an address that may be opened.
export function websiteUrl(input: string): URL | null {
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

// A tag's attributes, by lowercase name.
export function attributesOf(text: string): Record<string, string | undefined> {
  const attrs: Record<string, string> = {};
  for (const [, name, , double, single, bare] of text.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    attrs[name.toLowerCase()] = double ?? single ?? bare ?? "";
  }
  return attrs;
}

// The text of a bit of HTML, on one line.
export function textOf(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

export function decodeEntities(text: string): string {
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

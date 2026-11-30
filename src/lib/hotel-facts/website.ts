import { attributesOf, type Fetcher, politeFetch, textOf, Visitor, websiteUrl } from "@/lib/careful-web";
import { htmlToText } from "@/lib/email-copies/html-to-text";

// Reads a hotel's own website for its fact sheet: the home page and up to
// five more pages of the same website that are likely about rooms, the
// location and getting there, breakfast, pets, kids, parking, a pool or spa,
// or questions. It picks them from the home page's links by their words, in
// English, German, French, Italian, Spanish and Portuguese, and turns each
// page into plain text for the AI.
//
// It's as careful as the booking-system finder (src/lib/careful-web.ts):
// public websites only, a few requests, a few seconds for each and a minute
// at most in all, and it says who it is.

export type WebsitePage = { url: string; title: string; text: string };

export type WebsiteText = {
  // The website as it was opened, like https://hotel-alpina.ch/.
  website: string;
  // The home page first.
  pages: WebsitePage[];
  // Every address it requested, in order.
  requested: string[];
  // Why there's nothing to read, safe to show the hotel.
  problem: string | null;
};

export const factsUserAgent = "CreatorLinksFactSheet/1.0 (reads one hotel's own website for its fact sheet, about once a month)";

export const readingLimits = {
  // Pages besides the home page.
  morePages: 5,
  // Requests in total, redirects included.
  requests: 12,
  redirectsPerPage: 3,
  timeoutMs: 5000,
  // No new page after this long.
  totalMs: 60_000,
  bytes: 1_500_000,
  // The text the AI gets from each page.
  pageChars: 12_000,
  // A page's own description for search engines and apps (schema.org), which
  // often has the address, check-in times and whether pets are allowed.
  dataChars: 3_000,
};

export async function readWebsite(
  website: string,
  options: { fetch?: Fetcher; clock?: () => number } = {},
): Promise<WebsiteText> {
  const start = websiteUrl(website);
  if (!start) return { website: website.trim(), pages: [], requested: [], problem: "The website's address doesn't work, like hotel-alpina.ch." };
  const clock = options.clock ?? Date.now;
  const startedAt = clock();

  // After the home page, only pages of the same website are opened.
  let home: URL | null = null;
  const visitor = new Visitor(options.fetch ?? politeFetch, {
    limits: readingLimits,
    userAgent: factsUserAgent,
    skip: (url) => home !== null && !sameSite(url, home),
  });

  const first = await visitor.open(start);
  if (first.problem || !first.url) {
    return { website: start.href, pages: [], requested: visitor.requested, problem: first.problem ?? `Couldn't open ${start.href}.` };
  }
  if (first.html === null) {
    return { website: start.href, pages: [], requested: visitor.requested, problem: `${first.url.href} isn't a web page we can read.` };
  }
  home = first.url;
  const pages = [pageOf(home, first.html)];

  for (const url of pickPages(linksOn(first.html, home), home)) {
    if (visitor.spent() || clock() - startedAt > readingLimits.totalMs) break;
    const page = await visitor.open(url);
    // A page that can't be opened is left out; the rest are still read.
    if (page.url && page.html !== null && sameSite(page.url, home)) pages.push(pageOf(page.url, page.html));
  }

  const withText = pages.filter((page) => page.text !== "");
  if (withText.length === 0) {
    return {
      website: start.href,
      pages: [],
      requested: visitor.requested,
      problem: "The website has no text we could read. It may only show its text with JavaScript.",
    };
  }
  return { website: start.href, pages: withText, requested: visitor.requested, problem: null };
}

// The same website, with or without www.
export function sameSite(url: URL, home: URL): boolean {
  const host = (u: URL) => u.hostname.toLowerCase().replace(/^www\./, "");
  return host(url) === host(home);
}

// The kinds of pages worth reading, in the order they're worth it, and their
// words in English, German, French, Italian, Spanish and Portuguese. The
// words are matched whole, on text without accents.
const pageKinds: { kind: string; words: RegExp }[] = [
  {
    kind: "location",
    words:
      / (location|locations|directions|getting here|getting there|how to get here|how to find us|find us|arrival|contact|contact us|neighbou?rhood|surroundings|lage|anreise|anfahrt|kontakt|umgebung|wegbeschreibung|acces|plan d acces|situation|localisation|nous trouver|venir|quartier|posizione|dove siamo|come arrivare|come raggiungerci|contatti|dintorni|ubicacion|como llegar|donde estamos|contacto|contactos|localizacion|entorno|localizacao|como chegar|onde estamos|contato|arredores) /,
  },
  {
    kind: "rooms",
    words:
      / (rooms?|suites?|accommodations?|apartments?|zimmer\w*|suiten|unterkunft|appartements?|ferienwohnung\w*|chambres?|hebergements?|camere|stanze|alloggi\w*|appartamenti|habitacion\w*|alojamientos?|apartamentos?|quartos?|acomodac\w*|alojamentos?) /,
  },
  {
    kind: "questions",
    words:
      / (faqs?|questions|frequently asked|good to know|practical information|practical info|hotel information|information|info|services|amenities|facilities|house rules|haufige fragen|fragen|gut zu wissen|informationen|hausinfos?|ausstattung|leistungen|questions frequentes|infos pratiques|informations pratiques|informations|equipements|domande frequenti|informazioni|servizi|preguntas frecuentes|informacion|servicios|perguntas frequentes|informacoes|servicos) /,
  },
  {
    kind: "breakfast",
    words:
      / (breakfast|dining|restaurants?|food|fruhstuck|fruehstueck|kulinarik|gastronomie|petit dejeuner|colazione|ristorante|desayunos?|restaurante|gastronomia|pequeno almoco|cafe da manha) /,
  },
  {
    kind: "pets",
    words: / (pets?|pet friendly|dogs?|animals|haustier\w*|hunde?|tiere|animaux|chiens?|animali|cani|mascotas?|perros?|animales|animais|caes) /,
  },
  { kind: "parking", words: / (parking|car park|garage|parken|parkplatz\w*|parkplatze|tiefgarage|stationnement|parcheggi\w*|aparcamiento|estacionamiento|estacionamento) / },
  { kind: "kids", words: / (kids|children|family|families|kinder\w*|famili\w*|enfants|famille|bambini|famiglia|ninos|infantil|criancas) / },
  { kind: "pool_spa", words: / (pool|spa|wellness|sauna|swimming|schwimmbad|hallenbad|piscine|piscina|benessere|bienestar|bem estar|termas) / },
];

// Pages that never help: legal pages, jobs, news, vouchers, signing in, and
// the booking page itself.
const skipWords =
  / (privacy|cookies?|legal|imprint|impressum|terms|conditions generales|condiciones generales|condizioni generali|datenschutz|agb|mentions legales|cgv|privacidad|privacidade|aviso legal|note legali|jobs?|careers?|karriere|stellen\w*|emploi|lavora con noi|empleo|press|presse|blog|news|aktuelles|gift|vouchers?|gutschein\w*|bons? cadeaux?|newsletter|login|sign in|book|booking|book now|buchen|buchung|reserv\w*|prenot\w*|boek\w*|availability|verfugbarkeit|disponibilit\w*) /;

type Link = { url: URL; words: string };

// The home page's links to other pages of the same website, each once, with
// their words: the link's text and the words in its address.
function linksOn(html: string, home: URL): Link[] {
  const links: Link[] = [];
  const seen = new Set([withoutHash(home)]);
  for (const [, attributes, inner] of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const attrs = attributesOf(attributes);
    const href = attrs.href?.trim();
    if (!href || /^(#|mailto:|tel:|javascript:|data:)/i.test(href)) continue;
    let url: URL;
    try {
      url = new URL(textOf(href), home);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol) || !sameSite(url, home)) continue;
    if (/\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|mp4|ics)$/i.test(url.pathname)) continue;
    if (seen.has(withoutHash(url))) continue;
    seen.add(withoutHash(url));
    links.push({ url, words: plain(`${textOf(inner)} ${attrs.title ?? ""} ${attrs["aria-label"] ?? ""} ${pathWords(url)}`) });
  }
  return links;
}

// Up to five pages: for each kind in order, the first link of that kind on
// the home page, unless a page picked already covers it.
function pickPages(links: Link[], home: URL, max = readingLimits.morePages): URL[] {
  const homeLanguage = languageOf(home);
  const candidates = links
    .filter((link) => !skipWords.test(link.words))
    // On a website in several languages, the pages in the home page's language.
    .filter((link) => homeLanguage === null || [null, homeLanguage].includes(languageOf(link.url)))
    .map((link) => ({ url: link.url, kinds: new Set(pageKinds.filter(({ words }) => words.test(link.words)).map(({ kind }) => kind)) }))
    .filter((candidate) => candidate.kinds.size > 0);

  const picked: typeof candidates = [];
  const covered = new Set<string>();
  for (const { kind } of pageKinds) {
    if (picked.length >= max) break;
    if (covered.has(kind)) continue;
    const best = candidates.find((candidate) => !picked.includes(candidate) && candidate.kinds.has(kind));
    if (!best) continue;
    picked.push(best);
    for (const covers of best.kinds) covered.add(covers);
  }
  return picked.map((candidate) => candidate.url);
}

// A page as the AI reads it: its title, its own description for search
// engines if it has one, and its text, each cut to size.
export function pageOf(url: URL, html: string): WebsitePage {
  const title = textOf(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html)?.[1] ?? "");
  const data = [...html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi)]
    .map(([, json]) => json.trim())
    .filter(Boolean)
    .join("\n");
  const body = html.replace(/<(nav|noscript|svg|template|select|iframe|button)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
  const text = cut(htmlToText(body), readingLimits.pageChars);
  return {
    url: url.href,
    title,
    text: data ? `${text}\n\nThe page's description for search engines:\n${cut(data, readingLimits.dataChars)}`.trim() : text,
  };
}

// The start of a long text, ending at a line break where there's one near.
function cut(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const start = text.slice(0, limit);
  const lineEnd = start.lastIndexOf("\n");
  return lineEnd > limit * 0.8 ? start.slice(0, lineEnd) : start;
}

// Lowercase words without accents, with a space on both sides, so
// "Frühstück & Zimmer" becomes " fruhstuck zimmer ".
function plain(text: string): string {
  const words = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return ` ${words} `;
}

function pathWords(url: URL): string {
  try {
    return decodeURIComponent(url.pathname);
  } catch {
    return url.pathname;
  }
}

// The language at the start of an address, like "de" in /de/zimmer.
function languageOf(url: URL): string | null {
  return /^\/([a-z]{2})(?:[-_][a-z]{2})?(?:\/|$)/i.exec(url.pathname)?.[1].toLowerCase() ?? null;
}

function withoutHash(url: URL): string {
  return url.origin + url.pathname + url.search;
}

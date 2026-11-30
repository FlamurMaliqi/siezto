import { describe, expect, it } from "vitest";
import { alpinaHome, alpinaWebsite, pretendWebsites, webPage } from "@/dev/pretend-hotel-websites";
import { factsUserAgent, pageOf, readingLimits, readWebsite } from "./website";

const home = "https://hotel-alpina.ch/";

// A page with only these links: webPage() adds a menu with a Rooms link.
const bare = (body: string) => `<!doctype html><html><head><title>Hotel Alpina</title></head><body>${body}</body></html>`;

describe("picking pages", () => {
  it("reads the home page and the five pages most worth it, in German", async () => {
    const web = pretendWebsites(alpinaWebsite());

    const website = await readWebsite("hotel-alpina.ch", { fetch: web.fetch });

    expect(website.problem).toBeNull();
    expect(website.website).toBe(home);
    // The location, the rooms, questions, food and dogs: not parking, families
    // or the spa, which come after five. Never legal pages, jobs, vouchers, a
    // PDF, the booking page or social media.
    expect(website.pages.map((page) => page.url)).toEqual([
      alpinaHome,
      `${alpinaHome}lage-anreise`,
      `${alpinaHome}zimmer`,
      `${alpinaHome}faq`,
      `${alpinaHome}kulinarik`,
      `${alpinaHome}hunde`,
    ]);
    expect(web.urls()).toEqual([home, ...website.pages.map((page) => page.url)]);
  });

  it("knows the words in each of the six languages", async () => {
    const sites = {
      en: ["Rooms", "Getting here", "FAQ", "Breakfast", "Pets"],
      de: ["Zimmer", "Anreise", "Gut zu wissen", "Frühstück", "Haustiere"],
      fr: ["Chambres", "Accès", "Questions fréquentes", "Petit-déjeuner", "Animaux"],
      it: ["Camere", "Come arrivare", "Domande frequenti", "Colazione", "Animali"],
      es: ["Habitaciones", "Cómo llegar", "Preguntas frecuentes", "Desayuno", "Mascotas"],
      pt: ["Quartos", "Como chegar", "Perguntas frequentes", "Pequeno-almoço", "Animais"],
    };
    for (const [language, words] of Object.entries(sites)) {
      const links = words.map((word, index) => `<a href="/p${index}">${word}</a>`).join(" ");
      const pages: Record<string, string> = { [home]: bare(`${links} <a href="/news">News</a>`) };
      for (let index = 0; index < words.length; index++) pages[`${home}p${index}`] = bare(`<p>${words[index]}</p>`);
      const web = pretendWebsites(pages);

      const website = await readWebsite("hotel-alpina.ch", { fetch: web.fetch });

      expect(website.pages, language).toHaveLength(1 + words.length);
    }
  });

  it("finds pages by the words in their address too", async () => {
    const web = pretendWebsites({
      [home]: bare(`<a href="/en/getting-there/">→</a> <a href="/en/our-rooms">See more</a> <a href="/en/blog/rooms">Blog</a>`),
      [`${home}en/getting-there/`]: bare("<p>By train</p>"),
      [`${home}en/our-rooms`]: bare("<p>Twin rooms</p>"),
    });

    const website = await readWebsite("hotel-alpina.ch", { fetch: web.fetch });

    expect(website.pages.map((page) => page.url)).toEqual([home, `${home}en/getting-there/`, `${home}en/our-rooms`]);
  });

  it("keeps to the home page's language on a website in several languages", async () => {
    const web = pretendWebsites({
      "https://hotel-alpina.ch/en/": bare(`<a href="/de/zimmer">Zimmer</a> <a href="/en/rooms">Rooms</a>`),
      "https://hotel-alpina.ch/en/rooms": bare("<p>Rooms</p>"),
    });

    const website = await readWebsite("hotel-alpina.ch/en/", { fetch: web.fetch });

    expect(web.urls()).toEqual(["https://hotel-alpina.ch/en/", "https://hotel-alpina.ch/en/rooms"]);
    expect(website.pages).toHaveLength(2);
  });

  it("reads only the home page when no link is worth it", async () => {
    const web = pretendWebsites({
      [home]: bare(`<p>Welcome</p> <a href="/impressum">Impressum</a> <a href="/book">Rooms</a> <a href="/rooms.pdf">Rooms</a> <a href="https://other-hotel.ch/rooms">Rooms</a>`),
    });

    const website = await readWebsite("hotel-alpina.ch", { fetch: web.fetch });

    expect(web.urls()).toEqual([home]);
    expect(website.pages).toHaveLength(1);
  });
});

describe("the pages' text", () => {
  it("leaves out menus, scripts and styles, and keeps the page's description for search engines", () => {
    const page = pageOf(new URL(alpinaHome), String(alpinaWebsite()[alpinaHome]));

    expect(page.title).toBe("Hotel Alpina Zermatt – Ihr Hotel mit Matterhornblick");
    expect(page.text).toContain("Familiengeführtes Hotel im Dorfzentrum von Zermatt");
    expect(page.text).toContain("Dorfstrasse 12 · 3920 Zermatt · Schweiz");
    expect(page.text).toContain('"checkinTime":"15:00"');
    expect(page.text).not.toContain("Lage & Anreise");
    expect(page.text).not.toContain("dataLayer");
    expect(page.text).not.toContain("font-family");
  });

  it("keeps table rows on one line", () => {
    const page = pageOf(new URL(`${alpinaHome}zimmer`), String(alpinaWebsite()[`${alpinaHome}zimmer`]));
    expect(page.text).toContain("Doppelzimmer Matterhornblick | ab CHF 220 pro Nacht");
  });

  it("cuts a long page", () => {
    const long = Array.from({ length: 2000 }, (_, line) => `<p>Line ${line} about the hotel.</p>`).join("");
    const page = pageOf(new URL(home), webPage(long));
    expect(page.text.length).toBeLessThanOrEqual(readingLimits.pageChars);
    expect(page.text.length).toBeGreaterThan(readingLimits.pageChars * 0.8);
  });
});

describe("being careful", () => {
  it("never opens addresses inside a network", async () => {
    const web = pretendWebsites({
      [home]: bare(`<a href="/rooms">Rooms</a> <a href="/location">Location</a>`),
      [`${home}rooms`]: { redirect: "http://169.254.169.254/latest/meta-data/" },
      [`${home}location`]: bare("<p>In Zermatt</p>"),
    });

    for (const address of ["localhost:3000", "http://127.0.0.1/", "http://[::1]/", "intranet", "printer.local", "", "ftp://hotel.ch"]) {
      const website = await readWebsite(address, { fetch: web.fetch });
      expect(website.problem, address).toBe("The website's address doesn't work, like hotel-alpina.ch.");
    }
    expect(web.urls()).toEqual([]);

    const website = await readWebsite("hotel-alpina.ch", { fetch: web.fetch });
    expect(web.urls()).toEqual([home, `${home}location`, `${home}rooms`]);
    expect(website.pages.map((page) => page.url)).toEqual([home, `${home}location`]);
  });

  it("doesn't follow a page to another website", async () => {
    const web = pretendWebsites({
      [home]: bare(`<a href="/rooms">Rooms</a>`),
      [`${home}rooms`]: { redirect: "https://booking-engine.example/hotel-alpina" },
      "https://booking-engine.example/hotel-alpina": bare("<p>Not the hotel's own words</p>"),
    });

    const website = await readWebsite("hotel-alpina.ch", { fetch: web.fetch });

    expect(web.urls()).toEqual([home, `${home}rooms`]);
    expect(website.pages).toHaveLength(1);
  });

  it("makes a few requests at most, and stops after a minute", async () => {
    // Five pages worth reading, each redirecting on and on.
    const words = ["Rooms", "Location", "FAQ", "Breakfast", "Pets"];
    const pages: Record<string, string | { redirect: string }> = {
      [home]: bare(words.map((word) => `<a href="/${word.toLowerCase()}-0">${word}</a>`).join(" ")),
    };
    for (const word of words) {
      for (let hop = 0; hop < 10; hop++) pages[`${home}${word.toLowerCase()}-${hop}`] = { redirect: `/${word.toLowerCase()}-${hop + 1}` };
    }
    const web = pretendWebsites(pages);

    await readWebsite("hotel-alpina.ch", { fetch: web.fetch });
    expect(web.requests.length).toBe(readingLimits.requests);

    // Each page takes 25 seconds on a slow clock: after the minute, no new page.
    let time = 0;
    const slow = pretendWebsites({
      [home]: bare(`<a href="/rooms">Rooms</a> <a href="/location">Location</a> <a href="/faq">FAQ</a> <a href="/spa">Spa</a>`),
    });
    await readWebsite("hotel-alpina.ch", {
      fetch: async (url, init) => {
        time += 25_000;
        return slow.fetch(url, init);
      },
      clock: () => time,
    });
    expect(slow.requests.length).toBe(3);
  });

  it("says who it is, without personal details", async () => {
    const web = pretendWebsites({ [home]: webPage("<p>Hello</p>") });
    await readWebsite("hotel-alpina.ch", { fetch: web.fetch });
    expect(web.requests[0].headers.get("user-agent")).toBe(factsUserAgent);
    expect(factsUserAgent).not.toMatch(/@|flamur|fluencify/i);
  });

  it("says why when there's nothing to read", async () => {
    const web = pretendWebsites({
      "https://broken-hotel.ch/": { status: 500 },
      "https://script-hotel.ch/": `<html><body><div id="app"></div><script>render()</script></body></html>`,
      "https://pdf-hotel.ch/": { contentType: "application/pdf", body: "%PDF" },
    });

    expect((await readWebsite("no-such-hotel.ch", { fetch: web.fetch })).problem).toBe("Couldn't open https://no-such-hotel.ch/.");
    expect((await readWebsite("broken-hotel.ch", { fetch: web.fetch })).problem).toContain("(500)");
    expect((await readWebsite("script-hotel.ch", { fetch: web.fetch })).problem).toContain("only show its text with JavaScript");
    expect((await readWebsite("pdf-hotel.ch", { fetch: web.fetch })).problem).toContain("isn't a web page we can read");
  });
});

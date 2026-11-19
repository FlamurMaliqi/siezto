import { describe, expect, it } from "vitest";
import { exampleBookingPages, exampleWidgets, pretendWebsites, webPage } from "@/dev/pretend-hotel-websites";
import { findBookingSystem, isPrivateAddress, isPublic, userAgent } from "./find";
import { systemSignatures } from "./systems";

const home = "https://hotel-alpina.ch/";
const bookPage = "https://hotel-alpina.ch/book";

describe("every booking system", () => {
  // Apaleo has no booking page of its own, so only its code gives it away.
  const withPages = systemSignatures.filter((system) => system.bookingPages.length > 0);

  it("is recognised one way or another", () => {
    for (const system of systemSignatures) expect(system.bookingPages.length + system.marks.length, system.id).toBeGreaterThan(0);
  });

  it("has a made-up booking page to test with", () => {
    for (const system of withPages) expect(exampleBookingPages, system.id).toHaveProperty(system.id);
  });

  it.each(withPages.map((system) => [system.label, system] as const))(
    "recognises %s from the Book button",
    async (_, system) => {
      const example = exampleBookingPages[system.id];
      const web = pretendWebsites({ [home]: webPage(`<a class="button" href="${example}">Book now</a>`) });

      const finding = await findBookingSystem("hotel-alpina.ch", { fetch: web.fetch });

      expect(finding.system).toEqual({ id: system.id, label: system.label });
      expect(finding.bookingPageUrl).toBe(new URL(example).href);
      expect(finding.confidence).toBe("high");
      expect(finding.connects).toBe(system.connects);
      expect(finding.problem).toBeNull();
      // The booking system's own page isn't fetched: its address is enough.
      expect(web.urls()).toEqual([home]);
    },
  );

  const withWidgets = systemSignatures.filter((system) => system.marks.length > 0);

  it("has a made-up widget for each system the finder knows by its code", () => {
    for (const system of withWidgets) expect(exampleWidgets, system.id).toHaveProperty(system.id);
  });

  it.each(withWidgets.map((system) => [system.label, system] as const))(
    "recognises %s from its code on the hotel's own booking page",
    async (_, system) => {
      const web = pretendWebsites({
        [home]: webPage(`<a href="/book">Book your stay</a>`),
        [bookPage]: webPage(exampleWidgets[system.id]),
      });

      const finding = await findBookingSystem("https://hotel-alpina.ch", { fetch: web.fetch });

      expect(finding.system?.id).toBe(system.id);
      expect(finding.confidence).not.toBe("low");
      expect(web.urls()).toEqual([home, bookPage]);
    },
  );
});

describe("following the Book button", () => {
  it("follows a redirect to the booking page without opening it", async () => {
    const web = pretendWebsites({
      [home]: webPage(`<a href="/reservations">Reservations</a>`),
      "https://hotel-alpina.ch/reservations": { redirect: "https://be.synxis.com/?chain=1234&hotel=5678&utm_source=site" },
    });

    const finding = await findBookingSystem("hotel-alpina.ch", { fetch: web.fetch });

    expect(finding.system?.id).toBe("synxis");
    expect(finding.bookingPageUrl).toBe("https://be.synxis.com/?chain=1234&hotel=5678");
    expect(finding.bookingPageWithCode).toBe("https://be.synxis.com/?chain=1234&hotel=5678&Promo={code}");
    expect(web.urls()).toEqual([home, "https://hotel-alpina.ch/reservations"]);
  });

  it("finds a booking page framed on the hotel's own Book page", async () => {
    const web = pretendWebsites({
      [home]: webPage(`<a href="/book">Jetzt buchen</a>`),
      [bookPage]: webPage(`<iframe src="${exampleBookingPages.cloudbeds}"></iframe>`),
    });

    const finding = await findBookingSystem("hotel-alpina.ch", { fetch: web.fetch });

    expect(finding.system?.id).toBe("cloudbeds");
    expect(finding.bookingPageUrl).toBe(exampleBookingPages.cloudbeds);
    expect(finding.clues.join(" ")).toContain("booking frame");
  });

  it("reads which hotel it is from a booking form's hidden fields", async () => {
    const web = pretendWebsites({
      [home]: webPage(`
        <form action="https://be.synxis.com/" method="get">
          <input type="hidden" name="chain" value="1234">
          <input type="hidden" name="hotel" value="5678">
          <input type="date" name="arrive">
          <button>Check availability</button>
        </form>`),
    });

    const finding = await findBookingSystem("hotel-alpina.ch", { fetch: web.fetch });

    expect(finding.bookingPageUrl).toBe("https://be.synxis.com/?chain=1234&hotel=5678");
  });

  it("is less sure when the only clue is a widget on the home page", async () => {
    const web = pretendWebsites({ [home]: webPage(exampleWidgets.mews) });

    const finding = await findBookingSystem("hotel-alpina.ch", { fetch: web.fetch });

    expect(finding.system?.id).toBe("mews");
    expect(finding.confidence).toBe("low");
    expect(finding.bookingPageUrl).toBeNull();
  });

  it("says when it sees two booking systems", async () => {
    const web = pretendWebsites({
      [home]: webPage(`
        <a href="${exampleBookingPages.cloudbeds}">Book</a>
        <a href="${exampleBookingPages.beds24}">Book</a>
        <a href="${exampleBookingPages.cloudbeds}">Reserve</a>`),
    });

    const finding = await findBookingSystem("hotel-alpina.ch", { fetch: web.fetch });

    expect(finding.system?.id).toBe("cloudbeds");
    expect(finding.confidence).toBe("medium");
    expect(finding.clues.join(" ")).toContain("Beds24");
  });

  it("shows the Book button's page when it doesn't know the booking system", async () => {
    const engine = "https://booking.unknown-engine.example/hotel-alpina";
    const web = pretendWebsites({
      [home]: webPage(`<a href="${engine}">Book now</a>`),
      [engine]: webPage(`<h1>Choose your room</h1>`),
    });

    const finding = await findBookingSystem("hotel-alpina.ch", { fetch: web.fetch });

    expect(finding.system).toBeNull();
    expect(finding.bookingPageUrl).toBe(engine);
    expect(finding.connects).toBe("by-hand");
    expect(finding.confidence).toBe("low");
    expect(finding.problem).toBeNull();
  });

  it("doesn't follow links to Booking.com or social media", async () => {
    const web = pretendWebsites({
      [home]: webPage(`<a href="https://www.booking.com/hotel/ch/alpina.html">Book on Booking.com</a>`),
    });

    const finding = await findBookingSystem("hotel-alpina.ch", { fetch: web.fetch });

    expect(finding.system).toBeNull();
    expect(web.urls()).toEqual([home]);
    expect(finding.clues).toEqual(["The website has no Book button we could follow."]);
  });

  it("recognises a booking page typed in instead of the website, without opening it", async () => {
    const web = pretendWebsites({});

    const finding = await findBookingSystem(exampleBookingPages.mews, { fetch: web.fetch });

    expect(finding.system?.id).toBe("mews");
    expect(web.urls()).toEqual([]);
  });
});

describe("the link with a code", () => {
  const codeLink = async (page: string) => {
    const web = pretendWebsites({ [home]: webPage(`<a href="${page}">Book</a>`) });
    return (await findBookingSystem("hotel-alpina.ch", { fetch: web.fetch })).bookingPageWithCode;
  };

  it("puts the code where each booking page takes it", async () => {
    expect(await codeLink("https://alpina.booking.vayada.com/rooms")).toBe("https://alpina.booking.vayada.com/book?promoCode={code}");
    expect(await codeLink(exampleBookingPages.siteminder)).toBe(`${exampleBookingPages.siteminder}?promotion_code={code}`);
    expect(await codeLink(exampleBookingPages.cloudbeds)).toBe(`${exampleBookingPages.cloudbeds}#promo={code}`);
    expect(await codeLink(exampleBookingPages.beds24)).toBe("https://beds24.com/booking2.php?propid=2047&voucher={code}");
    expect(await codeLink(exampleBookingPages.guestline)).toBe(`${exampleBookingPages.guestline}&promoCode={code}`);
    expect(await codeLink(exampleBookingPages.rms)).toBe(`${exampleBookingPages.rms}?Pc={code}`);
  });

  it("keeps settings after the # where the page keeps them", async () => {
    expect(await codeLink(exampleBookingPages.staah)).toBe(`${exampleBookingPages.staah}&promoCode={code}`);
    expect(await codeLink("https://staahmax.staah.net/be/index_be?propertyId=NDYy&individual=true")).toBe(
      "https://staahmax.staah.net/be/index_be?propertyId=NDYy&individual=true&promoCode={code}",
    );
  });

  it("replaces a code that's already in the address", async () => {
    expect(await codeLink("https://be.synxis.com/?hotel=5678&promo=SUMMER")).toBe("https://be.synxis.com/?hotel=5678&Promo={code}");
    expect(await codeLink("https://hotels.cloudbeds.com/reservation/AbC123#checkin=2026-12-01&promo=OLD")).toBe(
      "https://hotels.cloudbeds.com/reservation/AbC123#checkin=2026-12-01&promo={code}",
    );
  });

  it("uses the hotel's own page when the booking engine runs there", async () => {
    const web = pretendWebsites({
      [home]: webPage(`<a href="/book?lang=en">Book</a>`),
      "https://hotel-alpina.ch/book?lang=en": webPage(exampleWidgets.cloudbeds),
    });

    const finding = await findBookingSystem("hotel-alpina.ch", { fetch: web.fetch });

    expect(finding.bookingPageUrl).toBe("https://hotel-alpina.ch/book?lang=en");
    expect(finding.bookingPageWithCode).toBe("https://hotel-alpina.ch/book?lang=en&promo={code}");
  });

  it("gives no link when the guest has to type the code in", async () => {
    expect(await codeLink(exampleBookingPages.guesty)).toBeNull();
    expect(await codeLink(exampleBookingPages.hostaway)).toBeNull();
  });
});

describe("being polite", () => {
  it("makes a few requests at most, however many Book links there are", async () => {
    const pages: Record<string, string> = {};
    for (let page = 0; page < 20; page++) {
      const links = Array.from({ length: 5 }, (_, link) => `<a href="/book-${page * 5 + link + 1}">Book</a>`).join("");
      pages[page === 0 ? home : `https://hotel-alpina.ch/book-${page}`] = webPage(links);
    }
    const web = pretendWebsites(pages);

    await findBookingSystem("hotel-alpina.ch", { fetch: web.fetch });

    expect(web.requests.length).toBeLessThanOrEqual(3);
  });

  it("stops following redirects after a few", async () => {
    const web = pretendWebsites({
      [home]: { redirect: "/a" },
      "https://hotel-alpina.ch/a": { redirect: "/b" },
      "https://hotel-alpina.ch/b": { redirect: "/c" },
      "https://hotel-alpina.ch/c": { redirect: "/d" },
      "https://hotel-alpina.ch/d": { redirect: "/e" },
    });

    const finding = await findBookingSystem("hotel-alpina.ch", { fetch: web.fetch });

    expect(finding.problem).toContain("redirects too many times");
    expect(web.requests.length).toBe(4);
  });

  it("says who it is, without personal details", async () => {
    const web = pretendWebsites({ [home]: webPage("") });

    await findBookingSystem("hotel-alpina.ch", { fetch: web.fetch });

    expect(web.requests[0].headers.get("user-agent")).toBe(userAgent);
    expect(userAgent).not.toMatch(/@|flamur|fluencify/i);
  });

  it("says when the website can't be opened", async () => {
    const web = pretendWebsites({ "https://hotel-alpina.ch/": { status: 500 } });

    const missing = await findBookingSystem("no-such-hotel.ch", { fetch: web.fetch });
    const broken = await findBookingSystem("hotel-alpina.ch", { fetch: web.fetch });

    expect(missing.problem).toBe("Couldn't open https://no-such-hotel.ch/.");
    expect(broken.problem).toContain("(500)");
    expect(broken.system).toBeNull();
  });

  it("never opens addresses inside a network", async () => {
    const web = pretendWebsites({
      [home]: webPage(`<a href="/book">Book</a>`),
      [bookPage]: { redirect: "http://169.254.169.254/latest/meta-data/" },
    });

    for (const address of ["localhost:3000", "http://127.0.0.1/", "http://[::1]/", "intranet", "printer.local", "", "ftp://hotel.ch"]) {
      const finding = await findBookingSystem(address, { fetch: web.fetch });
      expect(finding.problem, address).toBe("Enter the hotel's website, like hotel-alpina.ch.");
    }
    const finding = await findBookingSystem("hotel-alpina.ch", { fetch: web.fetch });
    expect(finding.clues.join(" ")).toContain("not a public website");
    expect(web.urls()).toEqual([home, bookPage]);
  });

  it("knows which addresses are private", () => {
    for (const address of ["10.1.2.3", "127.0.0.1", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) {
      expect(isPrivateAddress(address), address).toBe(true);
    }
    for (const address of ["8.8.8.8", "172.32.0.1", "2a00:1450:4001::200e"]) {
      expect(isPrivateAddress(address), address).toBe(false);
    }
    expect(isPublic(new URL("https://hotel-alpina.ch:8443/"))).toBe(false);
    expect(isPublic(new URL("https://user:pass@hotel-alpina.ch/"))).toBe(false);
  });
});

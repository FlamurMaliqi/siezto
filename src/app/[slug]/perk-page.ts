import { createHash } from "node:crypto";
import type { LinkTarget } from "@/server/links";

// The perk page: what a creator's link shows first when the hotel turned it
// on. Guests open it inside Instagram's and TikTok's browsers, so it's one
// small HTML response with its styles inline. It loads nothing from anywhere
// else and works without JavaScript; a few lines of script only add the copy
// button. Nothing is stored on the guest's device.

const escapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => escapes[char]);

// Corners: the ticket 20px, buttons 14px, the perk fully round.
const style = `
:root {
  color-scheme: light dark;
  --page: #e9ece8;
  --ticket: #fbfcfa;
  --ink: #18201c;
  --muted: #56615b;
  --line: #cfd6d0;
  --accent: #1d5a42;
  --accent-soft: #e1ede6;
  --button: #18201c;
  --button-ink: #f3f6f2;
  --shadow: 24 40 32;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  line-height: 1.45;
  -webkit-text-size-adjust: 100%;
  text-size-adjust: 100%;
}
@media (prefers-color-scheme: dark) {
  :root {
    --page: #0e1210;
    --ticket: #171c19;
    --ink: #e8ede9;
    --muted: #9aa69f;
    --line: #2d3531;
    --accent: #84d0aa;
    --accent-soft: #1d2b24;
    --button: #e8ede9;
    --button-ink: #121614;
    --shadow: 0 0 0;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--ink); }
main {
  display: grid;
  gap: 16px;
  align-content: start;
  max-width: 26rem;
  min-height: 100dvh;
  margin: 0 auto;
  padding: clamp(16px, 5vh, 48px) 16px calc(24px + env(safe-area-inset-bottom));
}
@media (min-width: 640px) and (min-height: 720px) { main { align-content: center; } }
p, h1 { margin: 0; }
.ticket {
  overflow: hidden;
  border-radius: 20px;
  background: var(--ticket);
  box-shadow: 0 1px 2px rgb(var(--shadow) / 0.08), 0 16px 40px -20px rgb(var(--shadow) / 0.35);
}
.offer { display: grid; gap: 6px; padding: 24px 24px 22px; }
.from { color: var(--muted); font-size: 0.9375rem; }
h1 { font-size: 1.375rem; font-weight: 650; line-height: 1.25; letter-spacing: -0.01em; overflow-wrap: anywhere; }
.discount { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; margin-top: 14px; font-size: 1.125rem; }
.discount strong { color: var(--accent); font-size: 3.75rem; font-weight: 750; line-height: 0.95; letter-spacing: -0.045em; }
.perk {
  justify-self: start;
  margin-top: 10px;
  padding: 6px 14px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
  overflow-wrap: anywhere;
}
.stub { position: relative; display: grid; gap: 10px; padding: 20px 24px 24px; border-top: 2px dashed var(--line); }
.stub::before, .stub::after {
  content: "";
  position: absolute;
  top: -12px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--page);
}
.stub::before { left: -11px; }
.stub::after { right: -11px; }
.label { color: var(--muted); font-size: 0.875rem; }
.code-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; }
.code {
  font-family: ui-monospace, "SF Mono", "Roboto Mono", Menlo, monospace;
  font-size: clamp(1.375rem, 7vw, 1.75rem);
  font-weight: 650;
  letter-spacing: 0.08em;
  overflow-wrap: anywhere;
  -webkit-user-select: all;
  user-select: all;
}
button, .book { font: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; }
#copy {
  min-width: 88px;
  min-height: 44px;
  padding: 0 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: transparent;
  color: var(--ink);
  font-weight: 600;
}
#copy[hidden] { display: none; }
#copy.done { border-color: var(--accent); color: var(--accent); }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.hint { color: var(--muted); font-size: 0.9375rem; }
.hint.must { color: var(--ink); font-weight: 550; }
.book {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 58px;
  padding: 0 20px;
  border-radius: 14px;
  background: var(--button);
  color: var(--button-ink);
  font-size: 1.0625rem;
  font-weight: 650;
  text-decoration: none;
}
:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
.where { color: var(--muted); font-size: 0.9375rem; text-align: center; overflow-wrap: anywhere; }
footer { margin-top: 8px; color: var(--muted); font-size: 0.8125rem; text-align: center; }
@media (prefers-reduced-motion: no-preference) {
  #copy, .book { transition: transform 120ms ease-out, color 160ms, border-color 160ms; }
  #copy:active, .book:active { transform: scale(0.98); }
}
`;

// Shows the copy button and copies the code. Older in-app browsers have no
// clipboard API, so it falls back to selecting the code and copying that.
const script = `
(() => {
  const button = document.getElementById("copy");
  const code = document.getElementById("code");
  const status = document.getElementById("copy-status");
  if (!button || !code || !status) return;
  button.hidden = false;
  let timer;
  button.addEventListener("click", async () => {
    let copied = false;
    try {
      await navigator.clipboard.writeText(code.textContent);
      copied = true;
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      try { copied = document.execCommand("copy"); } catch {}
    }
    button.textContent = copied ? "Copied" : "Copy";
    button.classList.toggle("done", copied);
    status.textContent = copied ? "Code copied." : "Hold the code to copy it.";
    clearTimeout(timer);
    timer = setTimeout(() => {
      button.textContent = "Copy";
      button.classList.remove("done");
    }, 2400);
  });
})();
`;

const hash = (text: string) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

// Allows only the page's own style and script: no images, fonts, frames or
// requests to anywhere, so nothing can track the guest from this page.
export const perkPageSecurityPolicy = [
  "default-src 'none'",
  `style-src ${hash(style)}`,
  `script-src ${hash(script)}`,
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

export function renderPerkPage(page: LinkTarget): string {
  const hotel = escapeHtml(page.hotelName);
  const creator = escapeHtml(page.creatorName);
  const discount = `${page.discountPercent}%`;
  // Admins type booking pages in with https://; anything else isn't a link.
  const href = /^https?:\/\//i.test(page.bookingLink) ? escapeHtml(page.bookingLink) : "#";
  const code = page.code === null ? null : escapeHtml(page.code);

  const ticketStub =
    code === null
      ? ""
      : `
    <div class="stub">
      <p class="label" id="code-label">Your code</p>
      <div class="code-row">
        <span class="code" id="code" aria-labelledby="code-label">${code}</span>
        <button type="button" id="copy" hidden>Copy</button>
      </div>
      <p class="visually-hidden" id="copy-status" role="status" aria-live="polite"></p>
      ${
        page.fillsInCode
          ? `<p class="hint">It's filled in for you on the booking page.</p>`
          : `<p class="hint must">Copy it, then enter it as the promo code when you book.</p>`
      }
    </div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="format-detection" content="telephone=no">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#e9ece8" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0e1210" media="(prefers-color-scheme: dark)">
<title>${discount} off at ${hotel}</title>
<meta property="og:title" content="${discount} off at ${hotel}">
<meta property="og:description" content="Shared by ${creator}. Book on the hotel's own website.">
<style>${style}</style>
</head>
<body>
<main>
  <article class="ticket" aria-labelledby="hotel">
    <div class="offer">
      <p class="from">Shared by ${creator}</p>
      <h1 id="hotel">${hotel}</h1>
      <p class="discount"><strong>${discount}</strong> <span>off your stay</span></p>
      ${page.perk ? `<p class="perk"><span aria-hidden="true">+ </span>${escapeHtml(page.perk)}</p>` : ""}
    </div>${ticketStub}
  </article>
  <a class="book" href="${href}">Book your stay <span aria-hidden="true">→</span></a>
  <p class="where">You book directly with ${hotel}, on its own website.</p>
  <footer>
    <p>${creator} gets a commission from the hotel when you stay. It costs you nothing.</p>
    <p>This page saves nothing on your device.</p>
  </footer>
</main>
${code === null ? "" : `<script>${script}</script>`}
</body>
</html>
`;
}

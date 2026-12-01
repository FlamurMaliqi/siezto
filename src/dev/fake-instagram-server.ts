import { createServer } from "node:http";
import { pretendClaudeApi } from "./fake-assistant";
import { createFakeInstagram } from "./fake-instagram";

// Runs the pretend Instagram on a laptop: `npm run fake-instagram`, next to
// `npm run dev`. It plays both of Meta's setups; .env.development points
// Creator Links at it with Unified Login. Its webhooks go to Creator Links
// at APP_URL (http://localhost:3000 unless set). It also plays a pretend AI at /pretend-claude, for trying the
// assistant without an Anthropic key; the README says how.
const port = Number(process.env.PORT ?? 4300);
const selfUrl = `http://localhost:${port}`;
const appUrl = process.env.APP_URL ?? "http://localhost:3000";

const fake = createFakeInstagram({ deliver: (request) => fetch(request), appUrl, selfUrl });

createServer(async (incoming, outgoing) => {
  const chunks: Buffer[] = [];
  for await (const chunk of incoming) chunks.push(chunk as Buffer);
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    for (const item of [value ?? []].flat()) headers.append(name, item);
  }
  const hasBody = incoming.method !== "GET" && incoming.method !== "HEAD";
  const request = new Request(new URL(incoming.url ?? "/", selfUrl), {
    method: incoming.method,
    headers,
    body: hasBody ? Buffer.concat(chunks) : undefined,
  });
  const response = new URL(request.url).pathname.startsWith("/pretend-claude/")
    ? await pretendClaudeApi(request)
    : await fake.handle(request);
  outgoing.writeHead(response.status, Object.fromEntries(response.headers));
  outgoing.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => {
  console.log(`Pretend Instagram: ${selfUrl}. Its webhooks go to ${appUrl}/webhooks/instagram.`);
});

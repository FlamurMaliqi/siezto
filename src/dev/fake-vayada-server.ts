import { createServer } from "node:http";
import { createFakeVayada } from "./fake-vayada";

// Runs the pretend Vayada on a laptop: `npm run fake-vayada`, next to
// `npm run dev`. .env.development already points Creator Links at it.
const port = Number(process.env.PORT ?? 4100);
const baseUrl = `http://localhost:${port}`;
const creatorLinksUrl = (process.env.CREATOR_LINKS_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const webhookUrl = `${creatorLinksUrl}/webhooks/vayada`;

const fake = createFakeVayada({ baseUrl, webhookUrl, deliver: (request) => fetch(request) });

createServer(async (incoming, outgoing) => {
  const chunks: Buffer[] = [];
  for await (const chunk of incoming) chunks.push(chunk as Buffer);
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    for (const item of [value ?? []].flat()) headers.append(name, item);
  }
  const hasBody = incoming.method !== "GET" && incoming.method !== "HEAD";
  const response = await fake.handle(
    new Request(new URL(incoming.url ?? "/", baseUrl), {
      method: incoming.method,
      headers,
      body: hasBody ? Buffer.concat(chunks) : undefined,
    }),
  );
  outgoing.writeHead(response.status, Object.fromEntries(response.headers));
  outgoing.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => {
  console.log(`Pretend Vayada: ${baseUrl}. Booking updates go to ${webhookUrl}.`);
});

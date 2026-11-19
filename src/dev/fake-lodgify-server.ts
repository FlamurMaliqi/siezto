import { createServer } from "node:http";
import { createFakeLodgify } from "./fake-lodgify";

// Runs the pretend Lodgify on a laptop: `npm run fake-lodgify`, next to
// `npm run dev`. .env.development already points Creator Links at it. The
// webhooks go to the address Creator Links subscribed when the hotel pasted
// the key.
const port = Number(process.env.PORT ?? 4200);
const baseUrl = `http://localhost:${port}`;

const fake = createFakeLodgify({ deliver: (request) => fetch(request) });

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
  console.log(`Pretend Lodgify: ${baseUrl}. Its API key is on that page.`);
});

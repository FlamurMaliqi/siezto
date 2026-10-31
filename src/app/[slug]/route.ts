import { getDb } from "@/db";
import { followLink } from "@/server/links";

// A creator's link. It sends the guest on to the hotel's booking page with the
// creator's code filled in, and sets no cookie.
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const destination = await followLink(await getDb(), slug.toLowerCase());
  if (!destination) {
    return new Response("This link doesn't exist.", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
  return new Response(null, {
    status: 302,
    headers: { location: destination, "cache-control": "no-store" },
  });
}

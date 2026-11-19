import { getDb } from "@/db";
import { followLink } from "@/server/links";
import { perkPageSecurityPolicy, renderPerkPage } from "./perk-page";

// A creator's link. It sends the guest on to the hotel's booking page with the
// creator's code filled in, or first shows the perk page if the hotel turned
// it on. It sets no cookie.
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const target = await followLink(await getDb(), slug.toLowerCase());
  if (!target) {
    return new Response("This link doesn't exist.", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
  if (!target.perkPage) {
    return new Response(null, {
      status: 302,
      headers: { location: target.bookingLink, "cache-control": "no-store" },
    });
  }
  return new Response(renderPerkPage(target), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": perkPageSecurityPolicy,
    },
  });
}

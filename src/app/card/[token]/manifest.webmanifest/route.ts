import { looksLikeToken } from "@/lib/rewards";

/**
 * Per-card web app manifest so "Add to Home Screen" opens THIS card (the site
 * manifest's start_url is "/"). No database lookup: an unknown token just
 * opens the card page, which 404s.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!looksLikeToken(token)) return new Response("Not found", { status: 404 });
  const start = `/card/${token}`;
  const body = {
    name: "J's Finest Rewards",
    short_name: "J's Rewards",
    description: "My J's Finest rewards card",
    id: start,
    start_url: start,
    scope: start,
    display: "standalone",
    background_color: "#0a0a0a",
    theme_color: "#0a0a0a",
    orientation: "portrait",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new Response(JSON.stringify(body), {
    headers: {
      "Content-Type": "application/manifest+json",
      "Cache-Control": "private, max-age=3600",
      "X-Robots-Tag": "noindex",
    },
  });
}

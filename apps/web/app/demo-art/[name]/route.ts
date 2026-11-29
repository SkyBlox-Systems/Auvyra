import { DEMO_ART } from "@/lib/demo/art";

/** The demo's sample pictures, at /demo-art/<name>.svg. Fixed, so they can be cached for a long time. */
export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  const svg = DEMO_ART[(await params).name.replace(/\.svg$/, "")];
  if (!svg) return new Response("Not found", { status: 404 });
  return new Response(svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" } });
}

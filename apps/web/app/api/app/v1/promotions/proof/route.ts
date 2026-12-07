import { absolute, APP_API_VERSION, appSite } from "@/lib/app-api";
import { promotionsProof } from "@/lib/services/promotions";

export const dynamic = "force-dynamic";

/**
 * What auvyra.org reads to check a station's promotions: the SHA-256 of the secret the station sends
 * with them (only whoever runs this website can send a secret that matches; the secret itself is never
 * shown), and who the station is, in its own words. The proof is empty until a promotion is sent.
 */
export async function GET() {
  const site = await appSite().catch(() => null);
  if (!site) return Response.json({ proof: "" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const { db, station, config } = site;
  return Response.json(
    {
      auvyra: { api: APP_API_VERSION },
      proof: await promotionsProof(db, station.id),
      name: station.name,
      tagline: config.tagline,
      logoUrl: absolute(station.branding.logoUrl),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

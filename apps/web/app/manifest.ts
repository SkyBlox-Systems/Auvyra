import type { MetadataRoute } from "next";
import { resolveTheme } from "@/lib/branding";
import { getDb } from "@/lib/db";
import { loadSiteConfig } from "@/lib/site-config";

export const dynamic = "force-dynamic";

/** Lets listeners add the station to a phone's home screen, under its own name and colors. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const fallback: MetadataRoute.Manifest = { name: "Auvyra", start_url: "/", display: "standalone" };
  try {
    const db = await getDb();
    const { items } = await db.stations.list({ perPage: 1 });
    const station = items[0];
    if (!station) return fallback;
    const config = await loadSiteConfig(db, station.id);
    return {
      name: station.name,
      short_name: station.name.slice(0, 12),
      description: config.tagline || station.description || undefined,
      start_url: "/",
      display: "standalone",
      background_color: resolveTheme(config).background,
      theme_color: station.branding.primaryColor,
      icons: [station.branding.faviconUrl ? { src: station.branding.faviconUrl, sizes: "any" } : { src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
    };
  } catch {
    return fallback;
  }
}

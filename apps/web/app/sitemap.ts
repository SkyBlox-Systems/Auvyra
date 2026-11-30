import type { MetadataRoute } from "next";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { hiddenPagePaths, isPubliclyVisible } from "@/lib/public-site";
import { eventData } from "@/lib/services/community";
import { loadSiteConfig } from "@/lib/site-config";

export const dynamic = "force-dynamic";

const STATIC_PATHS = ["", "/listen", "/schedule", "/presenters", "/news", "/articles", "/events", "/competitions", "/polls", "/podcasts", "/shoutouts", "/requests", "/charts", "/recently-played", "/apply", "/contact"];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const env = getEnv();
  const url = (path: string) => `${env.APP_URL.replace(/\/$/, "")}${path}`;
  const entries: MetadataRoute.Sitemap = STATIC_PATHS.map((path) => ({ url: url(path) }));
  try {
    const db = await getDb();
    const { items } = await db.stations.list({ perPage: 1 });
    const stationId = items[0]?.id;
    if (!stationId) return entries;
    const [config, news, articles, pages, presenters, shows, events, competitions] = await Promise.all([
      loadSiteConfig(db, stationId),
      db.news.listPublished(stationId, { perPage: 100 }),
      db.articles.listPublished(stationId, { perPage: 100 }),
      db.pages.listPublished(stationId, { perPage: 100 }),
      db.presenters.list({ stationId }, { perPage: 100 }),
      db.shows.listActive(stationId),
      db.records.list({ stationId, kind: "event", status: "published" }, { perPage: 100 }),
      db.records.list({ stationId, kind: "competition", status: "open" }, { perPage: 100 }),
    ]);
    const dated = (prefix: string, list: typeof news.items) =>
      list.filter((item) => isPubliclyVisible(item)).map((item) => ({ url: url(`${prefix}/${item.slug}`), lastModified: item.updatedAt }));
    const hidden = hiddenPagePaths(config);
    return [
      ...STATIC_PATHS.filter((path) => !hidden.has(path)).map((path) => ({ url: url(path) })),
      ...(config.features.listenAgain && !hidden.has("/listen-again") ? [{ url: url("/listen-again") }] : []),
      ...dated("/news", news.items),
      ...dated("/articles", articles.items as unknown as typeof news.items),
      ...dated("", pages.items as unknown as typeof news.items),
      ...presenters.items.filter((presenter) => presenter.status !== "inactive").map((presenter) => ({ url: url(`/presenters/${presenter.slug}`) })),
      ...shows.map((show) => ({ url: url(`/shows/${show.slug}`) })),
      ...events.items.filter((record) => eventData(record)).map((record) => ({ url: url(`/events/${record.value}`), lastModified: record.updatedAt })),
      ...competitions.items.map((record) => ({ url: url(`/competitions/${record.id}`), lastModified: record.updatedAt })),
    ];
  } catch {
    return entries;
  }
}

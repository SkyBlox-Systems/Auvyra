import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { isPubliclyVisible } from "@/lib/public-site";

export const dynamic = "force-dynamic";

const ITEMS = 20;

const escapeXml = (text: string) => text.replace(/[<>&'"]/g, (character) => `&#${character.charCodeAt(0)};`);

/** Stations subscribers can follow in a feed reader: news and articles, newest first. */
export async function GET() {
  const base = getEnv().APP_URL.replace(/\/$/, "");
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  const station = items[0];
  if (!station) return new Response("Not found", { status: 404 });

  const [news, articles] = await Promise.all([db.news.listPublished(station.id, { perPage: ITEMS }), db.articles.listPublished(station.id, { perPage: ITEMS })]);
  const posts = [
    ...news.items.map((item) => ({ ...item, path: `/news/${item.slug}` })),
    ...articles.items.map((item) => ({ ...item, path: `/articles/${item.slug}` })),
  ]
    .filter((post) => isPubliclyVisible(post))
    .toSorted((a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0))
    .slice(0, ITEMS);

  const entries = posts.map(
    (post) => `    <item>
      <title>${escapeXml(post.title)}</title>
      <link>${escapeXml(`${base}${post.path}`)}</link>
      <guid>${escapeXml(`${base}${post.path}`)}</guid>
      <pubDate>${post.publishedAt?.toUTCString()}</pubDate>
    </item>`,
  );

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${escapeXml(station.name)}</title>
    <link>${escapeXml(base)}</link>
    <description>${escapeXml(station.description ?? station.name)}</description>
${entries.join("\n")}
  </channel>
</rss>
`;
  return new Response(body, { headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}

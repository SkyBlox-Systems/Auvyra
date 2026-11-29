import { articleBlocks } from "@/lib/app-blocks";
import { appOff, absolute, answer, appSite, closedForMaintenance, notReady } from "@/lib/app-api";
import { isPubliclyVisible } from "@/lib/public-site";

export const dynamic = "force-dynamic";

/** The start of the story as plain text, for the list. Tags go, and the common entities are put back. */
function summaryOf(html: string): string {
  const text = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > 200 ? `${text.slice(0, 197).trimEnd()}…` : text;
}

/**
 * The latest published news, each with its story as blocks the app shows itself, and a link to the
 * article on the station's website. (Apps from before the blocks open the link instead.)
 */
export async function GET() {
  const site = await appSite().catch(() => null);
  if (!site) return notReady();
  if (!site.config.features.app) return appOff();
  if (site.closed) return closedForMaintenance(site);
  const { items } = await site.db.news.listPublished(site.station.id, { perPage: 30 });
  const now = new Date();
  return answer(
    {
      items: items
        .filter((item) => isPubliclyVisible(item, now))
        .map((item) => ({
          id: item.id,
          title: item.title,
          summary: summaryOf(item.body),
          imageUrl: absolute(item.featuredImageUrl),
          category: item.category,
          url: absolute(`/news/${item.slug}`),
          blocks: articleBlocks(item.body, absolute),
          publishedAt: item.publishedAt?.toISOString() ?? null,
        })),
    },
    200,
    60,
  );
}

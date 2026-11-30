import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { publicRecordings } from "@/lib/services/listen-again";
import { loadSiteConfig } from "@/lib/site-config";

export const dynamic = "force-dynamic";

const ITEMS = 50;

const escapeXml = (text: string) => text.replace(/[<>&'"]/g, (character) => `&#${character.charCodeAt(0)};`);

const duration = (seconds: number) => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${Math.floor(seconds / 3600)}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
};

/** Listen again as a podcast feed, so listeners can follow it in any podcast app. */
export async function GET() {
  const base = getEnv().APP_URL.replace(/\/$/, "");
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  const station = items[0];
  if (!station) return new Response("Not found", { status: 404 });
  const config = await loadSiteConfig(db, station.id);
  if (!config.features.listenAgain) return new Response("Not found", { status: 404 });

  const recordings = (await publicRecordings(db, station.id)).slice(0, ITEMS);
  const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: station.timezone });
  const entries = recordings.map((recording) => {
    const audio = `${base}/api/public/recordings/${recording.id}`;
    const title = `${recording.title}, ${when(recording.startedAt)}`;
    return `    <item>
      <title>${escapeXml(title)}</title>
      <description>${escapeXml(recording.host ? `${recording.title}, live with ${recording.host.name}.` : recording.title)}</description>
      <link>${escapeXml(recording.show ? `${base}/shows/${recording.show.slug}` : `${base}/listen-again`)}</link>
      <guid isPermaLink="false">${escapeXml(`${base}/listen-again#${recording.id}`)}</guid>
      <pubDate>${new Date(recording.endedAt).toUTCString()}</pubDate>
      <enclosure url="${escapeXml(audio)}" length="${recording.bytes}" type="${escapeXml(recording.mimeType)}" />
      <itunes:duration>${duration(recording.seconds)}</itunes:duration>
    </item>`;
  });

  const logo = station.branding.logoUrl ? new URL(station.branding.logoUrl, base).href : null;
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
  <channel>
    <title>${escapeXml(`${station.name}: Listen again`)}</title>
    <link>${escapeXml(`${base}/listen-again`)}</link>
    <description>${escapeXml(`Recent live shows from ${station.name}.`)}</description>
    <itunes:author>${escapeXml(station.name)}</itunes:author>
${logo ? `    <itunes:image href="${escapeXml(logo)}" />\n` : ""}${entries.join("\n")}
  </channel>
</rss>
`;
  return new Response(body, { headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}

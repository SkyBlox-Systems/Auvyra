import { Card, CardContent, CardHeader, CardTitle, cn } from "@auvyra/ui";
import { BarChart3 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ListenerChart } from "@/components/dashboard/listener-chart";
import { ListenerMap } from "@/components/dashboard/listener-map";
import { ListenerHeatmap } from "@/components/dashboard/listener-heatmap";
import { EmptyState, Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { bucketSamples, listenerHeatmap, summarizeListeners } from "@/lib/analytics";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getListenerInsights } from "@/lib/azuracast";
import { getDb } from "@/lib/db";
import { formatDate, formatTime } from "@/lib/format";
import { mostRead } from "@/lib/services/views";

export const metadata: Metadata = { title: "Analytics" };

const HOUR_MS = 60 * 60 * 1000;
const HEATMAP_MS = 28 * 24 * HOUR_MS;
const TOP_ITEMS = 10;
const RANGES = {
  "24h": { label: "24 hours", ms: 24 * HOUR_MS, buckets: 96 },
  "7d": { label: "7 days", ms: 7 * 24 * HOUR_MS, buckets: 84 },
  "30d": { label: "30 days", ms: 30 * 24 * HOUR_MS, buckets: 90 },
} as const;

type Range = keyof typeof RANGES;

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** A ranked list with a bar behind each count, so the gaps between places can be seen. */
function RankedBars({ items, empty }: { items: { key: string; label: string; note?: string; value: number }[]; empty: string }) {
  if (items.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  const top = Math.max(...items.map((item) => item.value));
  return (
    <ol className="grid gap-2.5">
      {items.map((item) => (
        <li key={item.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">
              {item.label}
              {item.note && <span className="text-muted"> · {item.note}</span>}
            </span>
            <span className="shrink-0 text-muted tabular-nums">{item.value}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-elevated">
            <div className="h-full rounded-full bg-primary" style={{ width: `${(item.value / top) * 100}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "station.view")) return <Forbidden />;
  const requested = (await searchParams).range;
  const range: Range = requested && requested in RANGES ? (requested as Range) : "24h";
  const { ms, buckets } = RANGES[range];

  const db = await getDb();
  const to = new Date();
  const from = new Date(to.getTime() - ms);
  const log = { stationId: station.id, from, to };
  const readDays = range === "24h" ? 1 : range === "7d" ? 7 : 30;
  const [samples, publishedNews, publishedArticles, newMessages, newApplications, topTracks, topArtists, weekSamples, topReads] = await Promise.all([
    db.listenerSamples.list({ stationId: station.id, from, to }),
    db.news.count({ stationId: station.id, status: "published" }),
    db.articles.count({ stationId: station.id, status: "published" }),
    db.contactSubmissions.count({ stationId: station.id, status: "new" }),
    db.applications.list({ stationId: station.id, status: "new" }, { perPage: 1 }),
    db.trackPlays.topTracks(log, TOP_ITEMS),
    db.trackPlays.topArtists(log, TOP_ITEMS),
    db.listenerSamples.list({ stationId: station.id, from: new Date(to.getTime() - HEATMAP_MS), to }),
    mostRead(db, station.id, { days: readDays, limit: TOP_ITEMS }),
  ]);
  const connected = await getListenerInsights(station.id);
  const summary = summarizeListeners(samples);
  const points = bucketSamples(samples, from, to, buckets);
  const heatmap = listenerHeatmap(weekSamples, station.timezone);

  const tiles = [
    { label: "Peak listeners", value: summary.peak, note: summary.peakAt ? `${formatDate(summary.peakAt, station.timezone)}, ${formatTime(summary.peakAt, station.timezone)}` : "No readings yet" },
    { label: "Average listeners", value: summary.average, note: `From ${summary.samples} readings` },
    { label: "Published content", value: publishedNews + publishedArticles, note: `${publishedNews} news, ${publishedArticles} articles` },
    { label: "Waiting for a reply", value: newMessages + newApplications.total, note: `${newMessages} messages, ${newApplications.total} applications` },
  ];

  return (
    <>
      <PageHeader title="Analytics" description="Auvyra reads your listener count every five minutes. System Settings controls how long it keeps that history. Where people listen from, and on what, comes live from AzuraCast." />
      <nav aria-label="Time range" className="mb-4 flex gap-1">
        {(Object.keys(RANGES) as Range[]).map((key) => (
          <Link
            key={key}
            href={`/dashboard/analytics?range=${key}`}
            aria-current={range === key ? "page" : undefined}
            className={cn("rounded-md px-3 py-1.5 text-sm transition-colors", range === key ? "bg-primary/15 text-foreground" : "text-muted hover:text-foreground")}
          >
            {RANGES[key].label}
          </Link>
        ))}
      </nav>

      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((tile) => (
          <Card key={tile.label} className="p-5">
            <dt className="text-sm text-muted">{tile.label}</dt>
            <dd className="mt-2 font-display text-4xl font-semibold tracking-tight tabular-nums">{tile.value}</dd>
            <dd className="mt-1 text-xs text-muted">{tile.note}</dd>
          </Card>
        ))}
      </dl>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Peak listeners</CardTitle>
        </CardHeader>
        <CardContent>
          {samples.length === 0 ? (
            <EmptyState icon={BarChart3} title="No readings in this range">
              Readings start once AzuraCast is connected and Auvyra has been running for a few minutes.
            </EmptyState>
          ) : (
            <>
              <ListenerChart points={points} timezone={station.timezone} longRange={range !== "24h"} />
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer text-muted">View as a table</summary>
                <div className="mt-2 max-h-64 overflow-y-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="text-xs text-muted">
                        <th className="py-1 font-medium">Time</th>
                        <th className="py-1 text-right font-medium">Peak listeners</th>
                      </tr>
                    </thead>
                    <tbody>
                      {points
                        .filter((point) => point.listeners !== null)
                        .map((point) => (
                          <tr key={point.at} className="border-t border-border">
                            <td className="py-1">
                              {formatDate(new Date(point.at), station.timezone)}, {formatTime(new Date(point.at), station.timezone)}
                            </td>
                            <td className="py-1 text-right tabular-nums">{point.listeners}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>When people listen</CardTitle>
        </CardHeader>
        <CardContent>
          {weekSamples.length === 0 ? (
            <p className="text-sm text-muted">This fills in over the first week of readings.</p>
          ) : (
            <>
              <ListenerHeatmap cells={heatmap} />
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer text-muted">View as a table</summary>
                <div className="mt-2 max-h-64 overflow-y-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="text-xs text-muted">
                        <th className="py-1 font-medium">Day and hour</th>
                        <th className="py-1 text-right font-medium">Average listeners</th>
                      </tr>
                    </thead>
                    <tbody>
                      {heatmap
                        .filter((cell) => cell.average !== null)
                        .map((cell) => (
                          <tr key={`${cell.day}-${cell.hour}`} className="border-t border-border">
                            <td className="py-1">
                              {WEEKDAYS[cell.day]} {String(cell.hour).padStart(2, "0")}:00
                            </td>
                            <td className="py-1 text-right tabular-nums">{cell.average}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Listening right now</CardTitle>
        </CardHeader>
        <CardContent>
          {connected.state === "not_configured" ? (
            <p className="text-sm text-muted">Connect AzuraCast under Integrations to see where people are listening from.</p>
          ) : connected.state === "no_key" ? (
            <p className="text-sm text-muted">
              Add an AzuraCast API key under{" "}
              <Link href="/dashboard/integrations" className="text-secondary underline underline-offset-2">
                Integrations
              </Link>{" "}
              to see where people are listening from and what they listen on.
            </p>
          ) : connected.state === "error" ? (
            <p className="text-sm text-muted">AzuraCast would not share its listener list: {connected.message}</p>
          ) : connected.insights.total === 0 ? (
            <p className="text-sm text-muted">Nobody is connected at the moment.</p>
          ) : (
            <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
              <div>
                {connected.insights.located === 0 ? (
                  <p className="text-sm text-muted">AzuraCast is not saying where listeners are. It needs a free GeoLite licence key, under Administration, then Install GeoLite IP Database, in AzuraCast.</p>
                ) : (
                  <ListenerMap places={connected.insights.places} />
                )}
                <p className="mt-2 text-xs text-muted">
                  {connected.insights.total} connected, read from AzuraCast up to a minute ago. Places are rounded to the nearest town, and Auvyra never stores anyone&apos;s address.
                </p>
              </div>
              <div className="grid content-start gap-5">
                <section aria-label="Countries">
                  <h3 className="mb-2 text-sm font-medium">Countries</h3>
                  <RankedBars items={connected.insights.countries.slice(0, TOP_ITEMS)} empty="No locations yet." />
                </section>
                <section aria-label="Devices">
                  <h3 className="mb-2 text-sm font-medium">Listening on</h3>
                  <RankedBars items={connected.insights.devices} empty="No devices yet." />
                </section>
                {connected.insights.apps.length > 0 && (
                  <section aria-label="Apps and browsers">
                    <h3 className="mb-2 text-sm font-medium">Apps and browsers</h3>
                    <RankedBars items={connected.insights.apps} empty="" />
                  </section>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Most played tracks</CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBars items={topTracks.map((track) => ({ key: track.trackKey, label: track.title, note: track.artist, value: track.plays }))} empty="Tracks appear here as the station plays them." />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Most played artists</CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBars items={topArtists.map((artist) => ({ key: artist.artist, label: artist.artist, value: artist.plays }))} empty="Artists appear here as the station plays them." />
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Most read</CardTitle>
        </CardHeader>
        <CardContent>
          <RankedBars items={topReads.map((item) => ({ key: item.id, label: item.title, note: item.kind === "news" ? "News" : "Article", value: item.views }))} empty="Reads of your news and articles appear here. Auvyra counts them without cookies, and keeps nothing about the reader." />
        </CardContent>
      </Card>
    </>
  );
}

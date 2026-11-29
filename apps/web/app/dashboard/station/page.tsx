import { expandShows } from "@auvyra/database";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import { Plug } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ListenerCard, NowPlayingCard, NowPlayingProvider } from "@/components/dashboard/now-playing";
import { EmptyState, Forbidden, SectionError } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getStationDetailsView } from "@/lib/azuracast";
import { getDb } from "@/lib/db";

export const metadata: Metadata = { title: "Station Overview" };

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export default async function StationOverviewPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "station.view")) return <Forbidden />;
  const canConnect = can(user.role, "integrations.manage");
  const db = await getDb();
  const now = new Date();
  const [details, news, articles, presenters, shows] = await Promise.all([
    getStationDetailsView(station.id),
    db.news.count({ stationId: station.id, status: "published" }),
    db.articles.count({ stationId: station.id, status: "published" }),
    db.presenters.list({ stationId: station.id, status: "active" }, { perPage: 1 }),
    db.shows.listActive(station.id),
  ]);
  const broadcasts = expandShows(shows, now, new Date(now.getTime() + WEEK_MS)).length;

  const facts = [
    { label: "Published news", value: news },
    { label: "Published articles", value: articles },
    { label: "Active presenters", value: presenters.total },
    { label: "Broadcasts in 7 days", value: broadcasts },
  ];

  return (
    <NowPlayingProvider>
      <PageHeader title={station.name} description={station.description ?? `Time zone: ${station.timezone}`} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <NowPlayingCard canConnect={canConnect} />
        <ListenerCard />
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {facts.map((fact) => (
          <Card key={fact.label} className="p-5">
            <dt className="text-sm text-muted">{fact.label}</dt>
            <dd className="mt-1 font-display text-3xl font-semibold tracking-tight tabular-nums">{fact.value}</dd>
          </Card>
        ))}
      </dl>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Streams</CardTitle>
          {details.state === "ok" && canConnect && (
            <Button asChild variant="ghost" size="sm">
              <Link href="/dashboard/integrations">Manage</Link>
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {details.state === "not_configured" ? (
            <EmptyState icon={Plug} title="AzuraCast is not connected">
              {canConnect ? (
                <>
                  <Link href="/dashboard/integrations" className="text-secondary underline underline-offset-2">
                    Connect your station
                  </Link>{" "}
                  to list its streams.
                </>
              ) : (
                "Streams appear here once your station is connected."
              )}
            </EmptyState>
          ) : details.state === "error" ? (
            <SectionError message={details.message} />
          ) : (
            <ul className="divide-y divide-border">
              {details.streams.map((stream) => (
                <li key={stream.url} className="flex flex-wrap items-center gap-2 py-2 text-sm first:pt-0 last:pb-0">
                  <span className="min-w-0 flex-1 truncate">{stream.label}</span>
                  {stream.url === details.preferredStream && <Badge variant="primary">Preferred</Badge>}
                  {stream.format && <Badge>{stream.format.toUpperCase()}</Badge>}
                  {stream.bitrate && <Badge>{stream.bitrate} kbps</Badge>}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </NowPlayingProvider>
  );
}

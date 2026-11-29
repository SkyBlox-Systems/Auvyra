import { Card, CardContent, CardHeader, CardTitle, cn } from "@auvyra/ui";
import { expandShows } from "@auvyra/database";
import { Activity, CalendarClock } from "lucide-react";
import Link from "next/link";
import { EmptyState, SectionError } from "@/components/dashboard/states";
import { ListenerCard, NowPlayingCard, NowPlayingProvider, PeakListenersCard } from "@/components/dashboard/now-playing";
import { PresenterDashboard } from "@/components/dashboard/presenter-dashboard";
import { LaunchChecklist } from "@/components/dashboard/launch-checklist";
import { NoticesCard } from "@/components/dashboard/notices-card";
import { hasQuickActions, QuickActions } from "@/components/dashboard/quick-actions";
import { WriterDashboard } from "@/components/dashboard/writer-dashboard";
import { summarizeListeners } from "@/lib/analytics";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { formatRelative, formatShowTime } from "@/lib/format";
import { isChecklistDismissed, launchSteps } from "@/lib/services/launch-checklist";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

async function loadOverview(stationId: string, seesActivity: boolean) {
  const db = await getDb();
  const now = new Date();
  const [publishedArticles, shows, activity, samples] = await Promise.all([
    db.articles.count({ stationId, status: "published" }),
    db.shows.listActive(stationId),
    seesActivity ? db.activityLogs.list({ stationId }, { perPage: 6 }) : { items: [] },
    db.listenerSamples.list({ stationId, from: new Date(now.getTime() - DAY_MS), to: now }),
  ]);
  const peak = samples.length > 0 ? summarizeListeners(samples).peak : null;
  const occurrences = expandShows(shows, now, new Date(now.getTime() + WEEK_MS));
  const presenterIds = shows.flatMap((show) => show.presenterIds);
  const presenters = presenterIds.length ? await db.presenters.findByIds(presenterIds) : [];
  const upcoming = occurrences.slice(0, 5).map((occurrence) => {
    const show = shows.find((candidate) => candidate.id === occurrence.showId);
    const hosts = presenters.filter((presenter) => show?.presenterIds.includes(presenter.id));
    return { ...occurrence, artworkUrl: show?.artworkUrl ?? null, presenter: hosts.map((host) => host.name).join(", ") };
  });
  return { publishedArticles, upcomingCount: occurrences.length, upcoming, activity: activity.items, peak };
}

function Stat({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <Card className="p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-2 font-display text-4xl font-semibold tracking-tight tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted">{hint}</p>
    </Card>
  );
}

export default async function DashboardPage() {
  const { user, station } = await getDashboardContext();
  if (user.role === "presenter") return <PresenterDashboard />;
  if (user.role === "writer") return <WriterDashboard />;

  // The log names what each person did, including staff and settings changes.
  const seesActivity = can(user.role, "station.manage");
  const quickActions = hasQuickActions(user.role);
  const overview = await loadOverview(station.id, seesActivity).catch(() => null);
  // The people who can act on the list see it, until they hide it.
  const db = await getDb();
  const checklist = seesActivity && !(await isChecklistDismissed(db, station.id).catch(() => true)) ? await launchSteps(db, station, getEnv().APP_URL).catch(() => null) : null;

  return (
    <NowPlayingProvider>
      <NoticesCard />
      <h1 className="text-2xl font-semibold tracking-tight">{station.name}</h1>
      <p className="mt-1 text-sm text-muted">Welcome back, {user.name}.</p>
      {checklist && <LaunchChecklist steps={checklist} />}

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ListenerCard />
        <PeakListenersCard peak={overview?.peak ?? null} />
        {overview ? (
          <>
            <Stat label="Published articles" value={overview.publishedArticles} hint="Across this station" />
            <Stat label="Upcoming shows" value={overview.upcomingCount} hint="In the next 7 days" />
          </>
        ) : (
          <div className="sm:col-span-2">
            <SectionError message="Could not load station statistics." />
          </div>
        )}
      </div>

      <div className={cn("mt-4 grid grid-cols-1 gap-4", quickActions && "xl:grid-cols-[1.5fr_1fr]")}>
        <NowPlayingCard canConnect={can(user.role, "integrations.manage")} />
        {quickActions && <QuickActions role={user.role} />}
      </div>

      <div className={cn("mt-4 grid grid-cols-1 gap-4", seesActivity && "xl:grid-cols-2")}>
        <Card>
          <CardHeader>
            <CardTitle>Upcoming shows</CardTitle>
          </CardHeader>
          <CardContent>
            {!overview ? (
              <SectionError message="Could not load the schedule." />
            ) : overview.upcoming.length === 0 ? (
              <EmptyState icon={CalendarClock} title="Nothing scheduled this week">
                {can(user.role, "schedule.manage") ? (
                  <>
                    <Link href="/dashboard/schedule/new" className="text-secondary underline underline-offset-2">
                      Add a show
                    </Link>{" "}
                    and it will appear here with its presenter and times.
                  </>
                ) : (
                  "Shows appear here once they are on the schedule."
                )}
              </EmptyState>
            ) : (
              <ul className="grid grid-cols-1 gap-3">
                {overview.upcoming.map((show) => (
                  <li key={`${show.showId}-${show.date}`} className="flex items-center gap-3">
                    {show.artworkUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={show.artworkUrl} alt="" className="size-11 rounded-md object-cover" />
                    ) : (
                      <div className="grid size-11 place-items-center rounded-md bg-elevated text-muted">
                        <CalendarClock className="size-4" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{show.name}</p>
                      <p className="truncate text-xs text-muted">{show.presenter || "No presenter assigned"}</p>
                    </div>
                    <p className="text-right text-xs text-muted tabular-nums">
                      {formatShowTime(show.startsAt, show.endsAt, station.timezone)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {seesActivity && (
        <Card>
          <CardHeader>
            <CardTitle>Recent activity</CardTitle>
          </CardHeader>
          <CardContent>
            {!overview ? (
              <SectionError message="Could not load recent activity." />
            ) : overview.activity.length === 0 ? (
              <EmptyState icon={Activity} title="No activity yet">
                Changes to integrations and content are recorded here.{" "}
                <Link href="/dashboard/integrations" className="text-secondary underline underline-offset-2">
                  Connect AzuraCast
                </Link>{" "}
                to make the first entry.
              </EmptyState>
            ) : (
              <ul className="grid grid-cols-1 gap-3">
                {overview.activity.map((entry) => (
                  <li key={entry.id} className="flex items-baseline justify-between gap-4 text-sm">
                    <span className="min-w-0 truncate">{entry.summary}</span>
                    <time dateTime={entry.createdAt.toISOString()} className="shrink-0 text-xs text-muted">
                      {formatRelative(entry.createdAt)}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        )}
      </div>
    </NowPlayingProvider>
  );
}

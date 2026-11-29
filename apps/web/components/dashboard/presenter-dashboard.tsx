import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import { CalendarClock, Headphones, MessageCircleHeart, UserRoundX } from "lucide-react";
import Link from "next/link";
import { Countdown } from "@/components/station/community";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { formatShowTime } from "@/lib/format";
import { findLinkedPresenter, loadPresenterDashboard } from "@/lib/services/presenters";
import { ListenerCard, NowPlayingCard, NowPlayingProvider } from "./now-playing";
import { NoticesCard } from "./notices-card";
import { EmptyState } from "./states";

function NotLinked() {
  return (
    <Card className="mt-6 p-5">
      <EmptyState icon={UserRoundX} title="Your account is not linked to a presenter profile yet">
        Ask your station manager to link it under Presenters. Your shows and listener figures then appear here.
      </EmptyState>
    </Card>
  );
}

export async function PresenterDashboard() {
  const { user, station } = await getDashboardContext();
  const db = await getDb();
  const presenter = await findLinkedPresenter(db, station.id, user.id);
  const data = presenter ? await loadPresenterDashboard(db, station.id, presenter.id) : null;
  const when = (show: { startsAt: Date; endsAt: Date }) => formatShowTime(show.startsAt, show.endsAt, station.timezone, { date: true });

  return (
    <NowPlayingProvider>
      <NoticesCard />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Hello, {presenter?.name ?? user.name}</h1>
          <p className="mt-1 text-sm text-muted">{data?.current ? `You are on air now: ${data.current.name}.` : `Your presenter dashboard for ${station.name}.`}</p>
        </div>
        <Button asChild>
          <Link href="/dashboard/studio">
            <Headphones aria-hidden="true" /> Open the Studio
          </Link>
        </Button>
      </div>

      {!presenter || !data ? (
        <NotLinked />
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-[1.5fr_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>{data.current ? "On air now" : "Your next show"}</CardTitle>
              {data.current && <Badge variant="success">Live</Badge>}
            </CardHeader>
            <CardContent>
              {data.current ? (
                <>
                  <p className="font-display text-3xl font-semibold tracking-tight">{data.current.name}</p>
                  <p className="mt-1 text-sm text-muted tabular-nums">{when(data.current)}</p>
                </>
              ) : data.next ? (
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="font-display text-3xl font-semibold tracking-tight wrap-anywhere">{data.next.name}</p>
                    <p className="mt-1 text-sm text-muted tabular-nums">{when(data.next)}</p>
                  </div>
                  <Countdown target={data.next.startsAt.toISOString()} />
                </div>
              ) : (
                <EmptyState icon={CalendarClock} title="Nothing scheduled">
                  Your shows appear here once the team adds you to the schedule.
                </EmptyState>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Your last show</CardTitle>
            </CardHeader>
            <CardContent>
              {!data.last ? (
                <p className="text-sm text-muted">Your listener figures appear here after your first show.</p>
              ) : (
                <>
                  <p className="truncate font-medium">{data.last.name}</p>
                  <p className="text-xs text-muted tabular-nums">{when(data.last)}</p>
                  {data.lastAudience ? (
                    <dl className="mt-3 grid grid-cols-2 gap-3">
                      <div>
                        <dt className="text-xs text-muted">Peak listeners</dt>
                        <dd className="font-display text-3xl font-semibold tabular-nums">{data.lastAudience.peak}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">Average</dt>
                        <dd className="font-display text-3xl font-semibold tabular-nums">{data.lastAudience.average}</dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="mt-2 text-sm text-muted">No listener readings were taken during this show.</p>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.5fr_1fr]">
        <NowPlayingCard canConnect={false} />
        <ListenerCard />
      </div>

      {presenter && data && (
        <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.5fr_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>Your upcoming shows</CardTitle>
            </CardHeader>
            <CardContent>
              {data.upcoming.length === 0 ? (
                <p className="text-sm text-muted">No shows in the next two weeks.</p>
              ) : (
                <ul className="grid gap-2">
                  {data.upcoming.map((show) => (
                    <li key={`${show.showId}-${show.date}`} className="flex items-baseline justify-between gap-4 text-sm">
                      <span className="min-w-0 truncate font-medium">{show.name}</span>
                      <span className="shrink-0 text-xs text-muted tabular-nums">{when(show)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <div className="grid content-start gap-4">
            <Card className="p-5">
              <EmptyState icon={MessageCircleHeart} title={data.pendingShoutouts === 1 ? "1 shoutout waiting" : `${data.pendingShoutouts} shoutouts waiting`}>
                <Link href="/dashboard/shoutouts" className="text-secondary underline underline-offset-2">
                  Review them
                </Link>{" "}
                so they can go on the wall.
              </EmptyState>
            </Card>
            <Card className="flex flex-wrap items-center gap-2 p-5">
              <p className="min-w-0 flex-1 basis-40 text-sm font-medium">Your public profile</p>
              <Button asChild variant="secondary" size="sm">
                <Link href="/dashboard/presenter/profile">Edit</Link>
              </Button>
              {presenter.status !== "inactive" && (
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/presenters/${presenter.slug}`}>View</Link>
                </Button>
              )}
            </Card>
          </div>
        </div>
      )}
    </NowPlayingProvider>
  );
}

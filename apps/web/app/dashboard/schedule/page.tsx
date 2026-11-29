import { Badge, Button } from "@auvyra/ui";
import { expandShows } from "@auvyra/database";
import { CalendarPlus, ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { WeekSchedule } from "@/components/dashboard/week-schedule";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { layoutWeek, weekStart } from "@/lib/schedule-view";

export const metadata: Metadata = { title: "Schedule" };

const statusBadges = {
  active: { label: "On the schedule", variant: "success" },
  draft: { label: "Draft", variant: "default" },
  archived: { label: "Archived", variant: "default" },
} as const;

export default async function SchedulePage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "station.view")) return <Forbidden />;
  const db = await getDb();
  const timezone = station.timezone;
  const monday = weekStart((await searchParams).week, timezone);
  const sunday = monday.plus({ days: 6 });

  const [active, all] = await Promise.all([
    db.shows.listActive(station.id),
    db.shows.list({ stationId: station.id }, { perPage: 100 }),
  ]);
  const occurrences = expandShows(active, monday.toJSDate(), monday.plus({ days: 7 }).toJSDate());
  const days = layoutWeek(occurrences, monday, timezone);
  const canManage = can(user.role, "schedule.manage");
  const shows = canManage ? all.items : all.items.filter((show) => show.status === "active");

  return (
    <>
      <PageHeader
        title="Schedule"
        description={`Your editorial schedule, shown in ${timezone}. It does not change what AzuraCast plays.`}
        action={
          canManage && (
            <Button asChild>
              <Link href="/dashboard/schedule/new">
                <CalendarPlus aria-hidden="true" /> Add show
              </Link>
            </Button>
          )
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="secondary" size="icon" className="size-9">
          <Link href={`/dashboard/schedule?week=${monday.minus({ weeks: 1 }).toISODate()}`} aria-label="Previous week">
            <ChevronLeft aria-hidden="true" />
          </Link>
        </Button>
        <Button asChild variant="secondary" size="icon" className="size-9">
          <Link href={`/dashboard/schedule?week=${monday.plus({ weeks: 1 }).toISODate()}`} aria-label="Next week">
            <ChevronRight aria-hidden="true" />
          </Link>
        </Button>
        <p className="font-medium tabular-nums">
          {monday.toFormat("d LLL")} – {sunday.toFormat("d LLL yyyy")}
        </p>
        <Button asChild variant="ghost" size="sm">
          <Link href="/dashboard/schedule">This week</Link>
        </Button>
      </div>

      <WeekSchedule days={days} timezone={timezone} canManage={canManage} />

      {shows.length > 0 && (
        <section className="mt-8">
          <h2 className="font-sans text-sm font-medium">All shows</h2>
          <ul className="mt-2 divide-y divide-border">
            {shows.map((show) => {
              const badge = statusBadges[show.status];
              return (
                <li key={show.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  {canManage ? (
                    <Link href={`/dashboard/schedule/${show.id}`} className="min-w-0 truncate hover:text-secondary">
                      {show.name}
                    </Link>
                  ) : (
                    <span className="min-w-0 truncate">{show.name}</span>
                  )}
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}

import { Button } from "@auvyra/ui";
import { expandShows } from "@auvyra/database";
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Radio } from "lucide-react";
import Link from "next/link";
import { WeekSchedule } from "@/components/dashboard/week-schedule";
import { PageBlocks } from "@/components/station/blocks";
import { OnAirStrip, PageBody, PageHero, RailSection } from "@/components/station/sections";
import { getOnAir, getPublicSite, pageMetadata, sitePage } from "@/lib/public-site";
import { layoutWeek, weekStart } from "@/lib/schedule-view";
import { getI18n } from "@/lib/i18n/server";

export const generateMetadata = pageMetadata("schedule", "Schedule");

export default async function PublicSchedulePage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const { t, language } = await getI18n();
  const { db, station, config } = await getPublicSite();
  const settings = sitePage(config, "schedule");
  const monday = weekStart((await searchParams).week, station.timezone);
  const [shows, onAir] = await Promise.all([db.shows.listActive(station.id), getOnAir(station.id)]);
  const occurrences = expandShows(shows, monday.toJSDate(), monday.plus({ days: 7 }).toJSDate());
  const days = layoutWeek(occurrences, monday, station.timezone, undefined, language);
  const isThisWeek = monday.toISODate() === weekStart(undefined, station.timezone).toISODate();

  return (
    <>
      <PageHero eyebrow={station.name} title={settings.title || "Schedule"} description={settings.description || `What is on and when. All times are ${station.timezone}.`} />
      <PageBlocks blocks={settings.blocks} place="above" />
      <PageBody className="site-stack">
        {(onAir.current || onAir.upcoming.length > 0) && (
          <RailSection title="On air" icon={Radio}>
            <OnAirStrip current={onAir.current} upcoming={onAir.upcoming} timezone={station.timezone} />
          </RailSection>
        )}
        <RailSection title="The week" icon={CalendarDays}>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button asChild variant="secondary" size="icon" className="size-9">
              <Link href={`/schedule?week=${monday.minus({ weeks: 1 }).toISODate()}`} aria-label={t("Previous week")}>
                <ChevronLeft aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild variant="secondary" size="icon" className="size-9">
              <Link href={`/schedule?week=${monday.plus({ weeks: 1 }).toISODate()}`} aria-label={t("Next week")}>
                <ChevronRight aria-hidden="true" />
              </Link>
            </Button>
            <p className="font-medium tabular-nums">
              {monday.toFormat("d LLL")} – {monday.plus({ days: 6 }).toFormat("d LLL yyyy")}
            </p>
            <span className="ml-auto flex items-center gap-1">
              {!isThisWeek && (
                <Button asChild variant="ghost" size="sm">
                  <Link href="/schedule">{t("This week")}</Link>
                </Button>
              )}
              <Button asChild variant="ghost" size="sm">
                <a href="/schedule.ics">
                  <CalendarPlus aria-hidden="true" /> {t("Add to calendar")}
                </a>
              </Button>
            </span>
          </div>
          <WeekSchedule days={days} timezone={station.timezone} canManage={false} slugs={Object.fromEntries(shows.map((show) => [show.id, show.slug]))} emptyText={t("Nothing scheduled.")} />
        </RailSection>
      </PageBody>
      <PageBlocks blocks={settings.blocks} />
    </>
  );
}

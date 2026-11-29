import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ShowForm } from "@/components/dashboard/show-form";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { timezoneOptions } from "@/lib/timezones";

export const metadata: Metadata = { title: "Edit show" };

export default async function EditShowPage({ params }: { params: Promise<{ id: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "schedule.manage")) return <Forbidden />;
  const db = await getDb();
  const show = await db.shows.findById((await params).id);
  if (show?.stationId !== station.id) notFound();
  const { items: presenters } = await db.presenters.list({ stationId: station.id }, { perPage: 100 });

  return (
    <>
      <PageHeader title={show.name} />
      <ShowForm
        presenters={presenters.map(({ id, name }) => ({ id, name }))}
        timezones={timezoneOptions(show.timezone, station.timezone)}
        initial={{
          id: show.id,
          name: show.name,
          description: show.description,
          artworkUrl: show.artworkUrl ?? "",
          presenterIds: show.presenterIds,
          timezone: show.timezone,
          startDate: show.startDate,
          startTime: show.startTime,
          durationMinutes: show.durationMinutes,
          recurrence: show.recurrence,
          exceptions: show.exceptions,
          isSpecialEvent: show.isSpecialEvent,
          status: show.status,
        }}
      />
    </>
  );
}

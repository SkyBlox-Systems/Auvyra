import type { Metadata } from "next";
import { ShowForm } from "@/components/dashboard/show-form";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { DateTime } from "luxon";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { timezoneOptions } from "@/lib/timezones";

export const metadata: Metadata = { title: "Add show" };

export default async function NewShowPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "schedule.manage")) return <Forbidden />;
  const db = await getDb();
  const { items: presenters } = await db.presenters.list({ stationId: station.id }, { perPage: 100 });

  return (
    <>
      <PageHeader title="Add show" />
      <ShowForm
        presenters={presenters.map(({ id, name }) => ({ id, name }))}
        timezones={timezoneOptions(station.timezone)}
        initial={{
          id: null,
          name: "",
          description: "",
          artworkUrl: "",
          presenterIds: [],
          timezone: station.timezone,
          startDate: DateTime.now().setZone(station.timezone).toISODate()!,
          startTime: "20:00",
          durationMinutes: 60,
          recurrence: { frequency: "weekly", daysOfWeek: [], until: null },
          exceptions: [],
          isSpecialEvent: false,
          status: "active",
        }}
      />
    </>
  );
}

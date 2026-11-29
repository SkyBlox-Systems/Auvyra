import type { Metadata } from "next";
import { StationForm } from "@/components/dashboard/station-form";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { timezoneOptions } from "@/lib/timezones";

export const metadata: Metadata = { title: "Station Settings" };

export default async function StationSettingsPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "station.manage")) return <Forbidden />;

  return (
    <>
      <PageHeader title="Station Settings" />
      <StationForm
        timezones={timezoneOptions(station.timezone)}
        initial={{
          name: station.name,
          slug: station.slug,
          description: station.description ?? "",
          timezone: station.timezone,
          socialLinks: station.socialLinks,
        }}
      />
    </>
  );
}

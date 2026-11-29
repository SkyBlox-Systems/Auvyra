import type { Metadata } from "next";
import { SeasonalForm } from "@/components/dashboard/seasonal-form";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { loadSeasonal } from "@/lib/seasonal";

export const metadata: Metadata = { title: "Seasonal Theme" };

export default async function SeasonalPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "appearance.manage")) return <Forbidden />;
  const seasonal = await loadSeasonal(await getDb(), station.id);
  return (
    <>
      <PageHeader title="Seasonal Theme" description="Dress your website up for Christmas. It sits on top of your own design, takes effect as soon as you save, and comes off by itself on the date you choose." />
      <SeasonalForm initial={seasonal} />
    </>
  );
}

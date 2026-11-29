import type { Metadata } from "next";
import { AppOptionsForm } from "@/components/dashboard/app-options-form";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { loadAppOptions } from "@/lib/app-options";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { loadSiteConfig } from "@/lib/site-config";

export const metadata: Metadata = { title: "Listener App" };

export default async function AppPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "appearance.manage")) return <Forbidden />;
  const db = await getDb();
  const [options, config] = await Promise.all([loadAppOptions(db, station.id), loadSiteConfig(db, station.id)]);

  return (
    <>
      <PageHeader title="Listener App" description="How your station looks in the Auvyra app for phones: its colour, what listeners see, and your own links. Nothing needs publishing." />
      {!config.features.app && (
        <p className="mb-4 max-w-2xl rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm">Listening in the Auvyra app is switched off for this station, so none of this shows. Switch it on in the Site Builder, under Features.</p>
      )}
      <AppOptionsForm initial={options} station={{ name: station.name, tagline: config.tagline, primary: station.branding.primaryColor, logoUrl: station.branding.logoUrl, requests: config.features.requests }} />
    </>
  );
}

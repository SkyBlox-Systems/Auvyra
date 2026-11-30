import type { Metadata } from "next";
import { DiscordActivity } from "@/components/station/discord-activity";
import { I18nProvider } from "@/components/station/i18n";
import { MESSAGES } from "@/lib/i18n/messages";
import { getBrowserPlayerView } from "@/lib/stream-pass-through";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { loadDiscordActivity } from "@/lib/services/discord-activity";
import { loadSiteConfig } from "@/lib/site-config";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Listen together", robots: { index: false, follow: false } };

/** The station as a Discord Activity. Discord opens it at the home page; proxy.ts sends that here. */
export default async function DiscordActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const inDiscord = typeof (await searchParams).instance_id === "string";
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  const station = items[0];
  const settings = await loadDiscordActivity(db);
  if (!station || !settings.enabled) {
    return (
      <main className="grid min-h-dvh place-items-center p-6 text-center">
        <p className="max-w-sm text-muted">This station hasn&apos;t turned on its Discord Activity yet.</p>
      </main>
    );
  }
  const config = await loadSiteConfig(db, station.id);
  const initial = await getBrowserPlayerView(station.id, config.showListenerCount);
  return (
    <div lang={config.language}>
      <I18nProvider language={config.language} messages={MESSAGES[config.language]}>
        <DiscordActivity applicationId={settings.applicationId} stationName={station.name} logoUrl={station.branding.logoUrl ? new URL(station.branding.logoUrl, getEnv().APP_URL).href : null} initial={initial} inDiscord={inDiscord} siteOrigin={new URL(getEnv().APP_URL).origin} />
      </I18nProvider>
    </div>
  );
}

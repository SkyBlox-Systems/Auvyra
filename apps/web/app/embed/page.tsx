import "../station-fonts";
import "../(station)/design.css";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EmbedPlayer } from "@/components/station/embed-player";
import { I18nProvider } from "@/components/station/i18n";
import { PlayerProvider } from "@/components/station/player-provider";
import { MESSAGES } from "@/lib/i18n/messages";
import { getBrowserPlayerView } from "@/lib/stream-pass-through";
import { brandingStyle } from "@/lib/branding";
import { getPublicSite } from "@/lib/public-site";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { robots: { index: false } };

/** A bare player other websites can place in an iframe. */
export default async function EmbedPage() {
  const { station, config } = await getPublicSite();
  if (!config.features.embed) notFound();
  const player = await getBrowserPlayerView(station.id, config.showListenerCount);

  return (
    <div style={brandingStyle(station.branding, config)} lang={config.language} data-buttons={config.design.buttons} className="grid h-dvh min-h-24 items-center bg-background font-sans text-foreground">
      <I18nProvider language={config.language} messages={MESSAGES[config.language]}>
        <PlayerProvider initial={player} stationName={station.name} features={config.features} bars={{ style: config.design.barStyle, color: config.design.barColor }}>
          <EmbedPlayer name={station.name} />
        </PlayerProvider>
      </I18nProvider>
    </div>
  );
}

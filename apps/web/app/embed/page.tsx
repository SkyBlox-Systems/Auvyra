import "../station-fonts";
import "../(station)/design.css";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EmbedPlayer } from "@/components/station/embed-player";
import { PlayerProvider } from "@/components/station/player-provider";
import { getPlayerView, type PlayerView } from "@/lib/azuracast";
import { brandingStyle } from "@/lib/branding";
import { getPublicSite } from "@/lib/public-site";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { robots: { index: false } };

/** A bare player other websites can place in an iframe. */
export default async function EmbedPage() {
  const { station, config } = await getPublicSite();
  if (!config.features.embed) notFound();
  const player = await getPlayerView(station.id, config.showListenerCount).catch((): PlayerView => ({ state: "unavailable" }));

  return (
    <div style={brandingStyle(station.branding, config)} data-buttons={config.design.buttons} className="grid h-dvh min-h-24 items-center bg-background font-sans text-foreground">
      <PlayerProvider initial={player} stationName={station.name} features={config.features} bars={{ style: config.design.barStyle, color: config.design.barColor }}>
        <EmbedPlayer name={station.name} />
      </PlayerProvider>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { ListenerCard, NowPlayingCard, NowPlayingProvider } from "@/components/dashboard/now-playing";
import { StudioPanels } from "@/components/dashboard/studio";
import { DeskLoader } from "@/components/live/desk-loader";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getNowPlayingView } from "@/lib/azuracast";
import { readableInk } from "@/lib/branding";
import { getDb } from "@/lib/db";
import { loadLiveConfig } from "@/lib/services/live";

export const metadata: Metadata = { title: "Broadcast desk", robots: { index: false } };
export const dynamic = "force-dynamic";

function Closed({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-background p-6 text-foreground">
      <div className="max-w-md text-center">
        <h1 className="font-display text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-3 text-sm text-muted">{children}</p>
      </div>
    </main>
  );
}

/**
 * The broadcast desk, on a page of its own: no dashboard menu, nothing but what a presenter needs on
 * air. It is the only page the Auvyra Live app shows.
 */
export default async function DeskPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "onair.view")) return <Closed title="This account cannot broadcast">Ask an owner of {station.name} to make you a presenter, then open the app again.</Closed>;
  const [config, playing] = await Promise.all([loadLiveConfig(await getDb(), station.id), getNowPlayingView(station.id).catch(() => null)]);
  if (!config.enabled) {
    return (
      <Closed title="Going live from the app is switched off">
        {can(user.role, "integrations.manage") ? (
          <>
            Switch it on under{" "}
            <Link href="/dashboard/integrations" className="text-secondary underline underline-offset-2">
              Integrations
            </Link>
            , in the Auvyra Live section, then come back.
          </>
        ) : (
          <>Ask an owner or administrator of {station.name} to switch it on under Integrations.</>
        )}
      </Closed>
    );
  }
  const someoneLive = playing?.state === "ok" && playing.live.isLive ? playing.live.streamerName || "Another presenter" : null;
  const seesStudio = can(user.role, "community.moderate");

  return (
    <DeskLoader
      presenterName={user.name}
      stationName={station.name}
      timezone={station.timezone}
      someoneLive={someoneLive}
      options={config.desk}
      brand={config.desk.branding ? { logoUrl: station.branding.logoUrl, primary: station.branding.primaryColor, ink: readableInk(station.branding.primaryColor) } : null}
      side={
        config.desk.stationPanel ? (
          <NowPlayingProvider>
            <NowPlayingCard canConnect={false} />
            <ListenerCard />
            {seesStudio && <StudioPanels stacked />}
          </NowPlayingProvider>
        ) : null
      }
    />
  );
}

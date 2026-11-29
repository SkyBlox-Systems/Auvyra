import type { Metadata } from "next";
import { ListenerCard, NowPlayingCard, NowPlayingProvider, UpNextCard } from "@/components/dashboard/now-playing";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";

export const metadata: Metadata = { title: "Now Playing" };

export default async function NowPlayingPage() {
  const { user } = await getDashboardContext();
  if (!can(user.role, "station.view")) return <Forbidden />;

  return (
    <NowPlayingProvider>
      <PageHeader title="Now Playing" description="Updates every 15 seconds." />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <NowPlayingCard canConnect={can(user.role, "integrations.manage")} />
        <div className="grid content-start gap-4">
          <ListenerCard />
          <UpNextCard />
        </div>
      </div>
    </NowPlayingProvider>
  );
}

import type { Metadata } from "next";
import { ListenerCard, NowPlayingCard, NowPlayingProvider, UpNextCard } from "@/components/dashboard/now-playing";
import { Forbidden } from "@/components/dashboard/states";
import { StudioPanels } from "@/components/dashboard/studio";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";

export const metadata: Metadata = { title: "Studio" };

export default async function StudioPage() {
  const { user } = await getDashboardContext();
  if (!can(user.role, "community.moderate")) return <Forbidden />;

  return (
    <NowPlayingProvider>
      <PageHeader title="Studio" description="Everything to keep open while you are on air. Updates every 15 seconds." />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <NowPlayingCard canConnect={can(user.role, "integrations.manage")} />
        <ListenerCard />
        <UpNextCard />
      </div>
      <StudioPanels />
    </NowPlayingProvider>
  );
}

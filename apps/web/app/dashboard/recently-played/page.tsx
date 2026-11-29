import { Card } from "@auvyra/ui";
import { ListMusic, Plug } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { RecentlyPlayedList } from "@/components/dashboard/recently-played-list";
import { EmptyState, Forbidden, SectionError } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getRecentSongsView } from "@/lib/azuracast";

export const metadata: Metadata = { title: "Recently Played" };

export default async function RecentlyPlayedPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "station.view")) return <Forbidden />;
  const canConnect = can(user.role, "integrations.manage");
  const view = await getRecentSongsView(station.id);

  return (
    <>
      <PageHeader title="Recently Played" />
      {view.state === "not_configured" ? (
        <Card className="p-5">
          <EmptyState icon={Plug} title="AzuraCast is not connected">
            {canConnect ? (
              <>
                <Link href="/dashboard/integrations" className="text-secondary underline underline-offset-2">
                  Connect your station
                </Link>{" "}
                to see what has played.
              </>
            ) : (
              "Tracks appear here once your station is connected."
            )}
          </EmptyState>
        </Card>
      ) : view.state === "error" ? (
        <Card className="p-5">
          <SectionError message={view.message} />
        </Card>
      ) : view.songs.length === 0 ? (
        <Card className="p-5">
          <EmptyState icon={ListMusic} title="Nothing has played yet">
            Tracks appear here as your station plays them.
          </EmptyState>
        </Card>
      ) : (
        <>
          {!view.hasApiKey && canConnect && (
            <p className="mb-4 text-sm text-muted">
              Showing the short public history.{" "}
              <Link href="/dashboard/integrations" className="text-secondary underline underline-offset-2">
                Add an API key
              </Link>{" "}
              to see more.
            </p>
          )}
          <RecentlyPlayedList songs={view.songs} timezone={station.timezone} />
        </>
      )}
    </>
  );
}

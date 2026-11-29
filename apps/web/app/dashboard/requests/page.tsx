import { Card } from "@auvyra/ui";
import type { Metadata } from "next";
import { clearRequestsAction, removeRequestAction } from "@/app/dashboard/admin-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { RadioNotice } from "@/components/dashboard/radio-notice";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { formatDate, formatTime } from "@/lib/format";
import { readRadio } from "@/lib/services/radio";

export const metadata: Metadata = { title: "Song Requests" };

export default async function RequestsPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "radio.manage")) return <Forbidden />;
  const view = await readRadio(station.id, (client, id) => client.getRequests(id));
  const pending = view.state === "ok" ? view.data.filter((item) => !item.played_at) : [];

  return (
    <>
      <PageHeader
        title="Song Requests"
        description="Requests waiting to play on your AzuraCast station."
        action={pending.length > 0 && <ActionButton action={clearRequestsAction} confirm="Clear all requests?">Clear all</ActionButton>}
      />
      {view.state !== "ok" ? (
        <RadioNotice view={view} />
      ) : pending.length === 0 ? (
        <Card className="p-5 text-sm text-muted">No requests are waiting. Listeners can request songs from AzuraCast&apos;s public player when requests are enabled.</Card>
      ) : (
        <ul className="grid grid-cols-1 gap-3">
          {pending.map((item) => {
            const track = item.track ?? item.song;
            const requested = item.timestamp ? new Date(item.timestamp * 1000) : null;
            return (
              <li key={item.id}>
                <Card className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="truncate text-sm font-medium">{track?.title || track?.text || "Unknown track"}</p>
                    <p className="truncate text-xs text-muted">
                      {[track?.artist, requested && `${formatDate(requested, station.timezone)}, ${formatTime(requested, station.timezone)}`].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <ActionButton variant="ghost" action={removeRequestAction.bind(null, item.id)}>
                    Remove
                  </ActionButton>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

import { Badge, Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import type { Metadata } from "next";
import { controlStationAction, removeQueueItemAction } from "@/app/dashboard/admin-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { RadioNotice } from "@/components/dashboard/radio-notice";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { readRadio } from "@/lib/services/radio";

export const metadata: Metadata = { title: "AutoDJ" };

export default async function AutoDjPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "radio.manage")) return <Forbidden />;
  const view = await readRadio(station.id, async (client, id) => ({
    status: await client.getServiceStatus(id),
    queue: await client.getQueue(id),
  }));

  return (
    <>
      <PageHeader title="AutoDJ" description="Controls apply to your live AzuraCast station immediately." />
      {view.state !== "ok" ? (
        <RadioNotice view={view} />
      ) : (
        <div className="grid grid-cols-1 gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Broadcasting</CardTitle>
              <div className="flex flex-wrap gap-2">
                <Badge variant={view.data.status.backendRunning ? "success" : "danger"}>AutoDJ {view.data.status.backendRunning ? "running" : "stopped"}</Badge>
                <Badge variant={view.data.status.frontendRunning ? "success" : "danger"}>Stream {view.data.status.frontendRunning ? "running" : "stopped"}</Badge>
              </div>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3">
              <ActionButton action={controlStationAction.bind(null, "skip")}>Skip this song</ActionButton>
              <ActionButton action={controlStationAction.bind(null, "disconnect")} confirm="Disconnect the live DJ?">
                Disconnect live DJ
              </ActionButton>
              <ActionButton action={controlStationAction.bind(null, "restart-all")} confirm="Restart? Listeners will drop.">
                Restart broadcasting
              </ActionButton>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Up next</CardTitle>
            </CardHeader>
            <CardContent>
              {view.data.queue.length === 0 ? (
                <p className="text-sm text-muted">The queue is empty.</p>
              ) : (
                <ol className="divide-y divide-border">
                  {view.data.queue.map((item) => (
                    <li key={item.id} className="flex items-center gap-3 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{item.song?.title || item.song?.text || "Unknown track"}</p>
                        <p className="truncate text-xs text-muted">{[item.song?.artist, item.playlist].filter(Boolean).join(" · ")}</p>
                      </div>
                      {item.is_request && <Badge variant="primary">Request</Badge>}
                      <ActionButton variant="ghost" action={removeQueueItemAction.bind(null, item.id)}>
                        Remove
                      </ActionButton>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}

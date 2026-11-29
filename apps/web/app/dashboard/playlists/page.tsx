import { Badge, Card } from "@auvyra/ui";
import type { Metadata } from "next";
import { togglePlaylistAction } from "@/app/dashboard/admin-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { RadioNotice } from "@/components/dashboard/radio-notice";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { readRadio } from "@/lib/services/radio";

export const metadata: Metadata = { title: "Playlists" };

function length(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

export default async function PlaylistsPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "radio.manage")) return <Forbidden />;
  const view = await readRadio(station.id, (client, id) => client.listPlaylists(id));

  return (
    <>
      <PageHeader title="Playlists" description="Switch AzuraCast playlists on or off. Create and schedule them in AzuraCast." />
      {view.state !== "ok" ? (
        <RadioNotice view={view} />
      ) : view.data.length === 0 ? (
        <Card className="p-5 text-sm text-muted">This station has no playlists yet.</Card>
      ) : (
        <ul className="grid grid-cols-1 gap-3">
          {view.data.map((playlist) => (
            <li key={playlist.id}>
              <Card className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="truncate text-sm font-medium">{playlist.name}</p>
                  <p className="truncate text-xs text-muted">
                    {playlist.num_songs} songs · {length(playlist.total_length)} · Weight {playlist.weight}
                  </p>
                </div>
                {playlist.is_jingle && <Badge>Jingle</Badge>}
                <Badge variant={playlist.is_enabled ? "success" : "default"}>{playlist.is_enabled ? "Enabled" : "Disabled"}</Badge>
                <ActionButton variant="secondary" action={togglePlaylistAction.bind(null, playlist.id)}>
                  {playlist.is_enabled ? "Disable" : "Enable"}
                </ActionButton>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

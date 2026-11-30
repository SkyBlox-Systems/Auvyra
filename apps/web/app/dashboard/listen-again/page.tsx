import { Badge, Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import { History } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { setRecordingHiddenAction } from "@/app/dashboard/listen-again-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { EmptyState, Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { lengthText } from "@/components/station/recordings";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { formatDate, formatTime } from "@/lib/format";
import { loadRecordings } from "@/lib/services/listen-again";
import { loadSiteConfig } from "@/lib/site-config";

export const metadata: Metadata = { title: "Listen Again" };

/** Recordings of live shows from AzuraCast, and which of them listeners can play. */
export default async function ListenAgainDashboardPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "content.publish")) return <Forbidden />;
  const db = await getDb();
  const [result, config] = await Promise.all([loadRecordings(db, station.id), loadSiteConfig(db, station.id)]);
  const on = config.features.listenAgain;
  const canSwitch = can(user.role, "appearance.manage");

  return (
    <>
      <PageHeader title="Listen Again" description="Recordings of your live shows, for listeners to catch up on. They come from AzuraCast, which records each live broadcast when you ask it to." />
      <Card className="mb-4 max-w-3xl">
        <CardHeader>
          <CardTitle>{on ? "Listen again is on" : "Listen again is off"}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <p>
            {on ? (
              <>
                Listeners find recordings at{" "}
                <Link href="/listen-again" className="underline underline-offset-2">
                  /listen-again
                </Link>
                , on each show&apos;s page, and in a podcast feed. Hide any you don&apos;t want public.
              </>
            ) : (
              <>Nothing is public until you turn it on. {canSwitch ? "Turn it on in the Site Builder, under Features." : "An owner or administrator can turn it on in the Site Builder, under Features."}</>
            )}
          </p>
          <p className="text-muted">
            To record live shows, turn on <strong className="text-foreground">Record Live Broadcasts</strong> in AzuraCast, in the station&apos;s profile. AzuraCast keeps recordings
            for as long as its own settings say. Your AzuraCast API key needs permission to manage streamers.
          </p>
          {canSwitch && !on && (
            <p>
              <Link href="/builder" className="underline underline-offset-2">
                Open the Site Builder
              </Link>
            </p>
          )}
        </CardContent>
      </Card>

      {result.state === "not_configured" && (
        <Card className="max-w-3xl p-5">
          <EmptyState icon={History} title="AzuraCast isn't connected">
            Connect it under Integrations first.
          </EmptyState>
        </Card>
      )}
      {(result.state === "no_access" || result.state === "error") && (
        <p role="alert" className="max-w-3xl text-sm text-danger">
          {result.message}
        </p>
      )}
      {result.state === "ok" && result.recordings.length === 0 && (
        <Card className="max-w-3xl p-5">
          <EmptyState icon={History} title="No recordings yet">
            Recordings appear here after a live show ends, once AzuraCast is recording them.
          </EmptyState>
        </Card>
      )}
      {result.state === "ok" && result.recordings.length > 0 && (
        <ul className="grid max-w-3xl gap-2" aria-label="Recordings">
          {result.recordings.map((recording) => (
            <li key={recording.id} className="grid gap-2 rounded-lg border border-border bg-surface p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {recording.title}
                  {recording.hidden && <Badge>Hidden</Badge>}
                </p>
                <p className="text-xs text-muted tabular-nums">
                  {formatDate(new Date(recording.startedAt), station.timezone)}, {formatTime(new Date(recording.startedAt), station.timezone)} · {lengthText(recording.seconds)}
                  {recording.host ? ` · ${recording.host.name}` : ""}
                </p>
              </div>
              <ActionButton action={setRecordingHiddenAction.bind(null, recording.id, !recording.hidden)}>{recording.hidden ? "Show to listeners" : "Hide from listeners"}</ActionButton>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

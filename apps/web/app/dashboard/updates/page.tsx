import { Badge, Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import type { Metadata } from "next";
import { checkForUpdateAction, moveToPublicAction, updateNowAction } from "@/app/dashboard/updates-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { UpdateSettingsForm } from "@/components/dashboard/update-settings-form";
import { getDashboardContext } from "@/lib/auth/guards";
import { buildChannel, CHANNEL_LABELS } from "@/lib/build-channel";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { formatRelative } from "@/lib/format";
import { currentVersion, publicMoveStatus, loadUpdateConfig, loadUpdateState, readUpdaterLog, readUpdaterStatus, readableMessage, UPDATE_HOUR, updateAvailable, updateLabel } from "@/lib/services/updates";

export const metadata: Metadata = { title: "Updates" };
export const dynamic = "force-dynamic";

const STATES: Record<string, { label: string; variant: "success" | "warning" | "danger" | "default" }> = {
  working: { label: "Installing", variant: "warning" },
  done: { label: "Updated", variant: "success" },
  failed: { label: "Failed", variant: "danger" },
  "rolled-back": { label: "Rolled back", variant: "danger" },
};

export default async function UpdatesPage() {
  const { user } = await getDashboardContext();
  if (!can(user.role, "system.manage")) return <Forbidden />;
  const db = await getDb();
  const [state, config, updater, log, move] = await Promise.all([loadUpdateState(db), loadUpdateConfig(db), readUpdaterStatus(), readUpdaterLog(), publicMoveStatus(db)]);
  const movesItself = config.automatic && config.allowedByServer;
  const available = updateAvailable(state, updater?.installedCommit);
  const lastRun = updater ? STATES[updater.state] : undefined;

  return (
    <div className="max-w-3xl">
      <PageHeader title="Updates" description="New versions of Auvyra come from auvyra.org. Your settings, database and uploads stay as they are." />

      {move !== "not-needed" && (
        <section aria-label="Moving to the public build" className="mb-4 grid gap-3 rounded-lg border border-primary/40 bg-primary/10 p-4 text-sm">
          <p className="font-medium">This station runs a private testing build. On 30 November it moves to the public testing build.</p>
          <p>
            {move === "automatic"
              ? "It's past 12:00 UTC on 30 November, so the move has begun."
              : "From 12:00 UTC on 30 November it updates itself to the public testing build. Between midnight and 12:00 UTC that day you can move it yourself, here."}{" "}
            Your settings, content, uploads and accounts are kept, and the updater backs up the database first. Afterwards it follows releases rather than every change, and needs no invite code.
          </p>
          {!movesItself && <p className="text-warning">Automatic updates are off on this station, so it won&apos;t move by itself. Come back on 30 November and use the button below.</p>}
          {move !== "before" && updater?.running && (
            <div>
              <ActionButton action={moveToPublicAction} variant="default" size="default" confirm="Move to the public testing build now? The site restarts.">
                Move to the public build now
              </ActionButton>
            </div>
          )}
          {move !== "before" && !updater?.running && <p className="text-warning">The updater isn&apos;t running, so the move can&apos;t happen. Start it, as the Updater section below says.</p>}
        </section>
      )}

      <Card>
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm text-muted">This station runs</p>
              <p className="text-2xl font-semibold">Auvyra {currentVersion}</p>
              <p className="text-sm text-muted">{CHANNEL_LABELS[buildChannel()]}</p>
              {updater?.installedCommit && <p className="font-mono text-xs text-muted">from commit {updater.installedCommit.slice(0, 7)}</p>}
            </div>
            <ActionButton action={checkForUpdateAction}>Check now</ActionButton>
          </div>
          {available ? (
            <div className="grid gap-3 rounded-lg border border-primary/40 bg-primary/5 p-4">
              <p role="status" className="font-medium">
                {available.channel === "main"
                  ? `A new change is on GitHub: ${available.tag}${available.publishedAt ? `, pushed ${available.publishedAt.slice(0, 16).replace("T", " ")} UTC` : ""}.`
                  : `Auvyra ${available.version} is out${available.publishedAt ? `, released ${available.publishedAt.slice(0, 10)}` : ""}.`}
              </p>
              {readableMessage(available.notes) && <p className="max-h-64 overflow-y-auto text-sm whitespace-pre-line wrap-anywhere text-muted">{readableMessage(available.notes)}</p>}
              {updater?.running && (
                <div>
                  <ActionButton action={updateNowAction} variant="default" size="default" confirm={`Install ${updateLabel(available)} now? The site restarts.`}>
                    Update now
                  </ActionButton>
                </div>
              )}
            </div>
          ) : (
            <p role="status" className="text-sm">
              {state.latest ? "You're up to date." : state.checkedAt ? "Nothing has been published yet." : "Not checked yet."}
            </p>
          )}
          <p className="text-xs text-muted">
            {state.checkedAt ? `Last checked ${formatRelative(new Date(state.checkedAt))}. ` : ""}
            {state.checkError ? `${state.checkError} ` : ""}Auvyra checks {config.when === "soon" ? "every 15 minutes" : "every six hours"}.
          </p>
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Updater</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          {!updater ? (
            <p>
              This installation has no updater, so new versions are only announced here. Installs made with Docker Compose include one. To update by
              hand, get the new version and run <code className="font-mono">docker compose up -d --build</code>.
            </p>
          ) : !updater.running ? (
            <p className="text-warning">
              The updater isn&apos;t running, so updates can&apos;t be installed. On the server, in the Auvyra folder, run{" "}
              <code className="font-mono">docker compose up -d updater</code>.
            </p>
          ) : (
            <p className="flex flex-wrap items-center gap-2">
              <Badge variant="success">Running</Badge>
              {lastRun && (
                <>
                  <span>Last update:</span>
                  <Badge variant={lastRun.variant}>{lastRun.label}</Badge>
                  <span className="text-muted">
                    {updater.from && updater.version ? `${updater.from} to ${updater.version}` : updater.version}
                    {updater.state === "working" && updater.step ? `, ${updater.step}` : ""}
                    {updater.finishedAt ? `, ${updater.finishedAt.slice(0, 16).replace("T", " ")} UTC` : ""}
                  </span>
                </>
              )}
            </p>
          )}
          {updater?.message && <p className={updater.state === "failed" || updater.state === "rolled-back" ? "text-danger" : "text-muted"}>{updater.message}</p>}
          {state.requested && (
            <p className="text-muted">
              {state.requested.label[0]?.toUpperCase()}
              {state.requested.label.slice(1)} was handed to the updater {formatRelative(new Date(state.requested.at))}, by {state.requested.by}.
            </p>
          )}
          {log && (
            <details>
              <summary className="cursor-pointer text-muted">The updater&apos;s log</summary>
              <pre className="mt-2 max-h-80 overflow-auto rounded-md border border-border p-3 font-mono text-xs whitespace-pre-wrap">{log}</pre>
            </details>
          )}
        </CardContent>
      </Card>

      <div className="mt-4">
        <UpdateSettingsForm
          automatic={config.automatic}
          allowedByServer={config.allowedByServer}
          follow={config.follow}
          canFollowMain={buildChannel() !== "public"}
          when={config.when}
          testerEmail={config.testerEmail}
          hasInviteCode={config.hasInviteCode}
          updateHour={UPDATE_HOUR}
        />
      </div>
    </div>
  );
}

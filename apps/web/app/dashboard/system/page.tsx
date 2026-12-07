import { DATABASE_ENGINES } from "@auvyra/database";
import { Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import { Activity, CircleAlert, CircleCheck } from "lucide-react";
import type { Metadata } from "next";
import { pruneActivityAction, signOutOtherSessionsAction } from "@/app/dashboard/admin-actions";
import { forgetDemoStartingPointAction, saveDemoStartingPointAction } from "@/app/dashboard/demo-actions";
import { BackupsCard } from "@/components/dashboard/backups-card";
import { ActionButton } from "@/components/dashboard/action-button";
import { SecurityPolicyForm } from "@/components/dashboard/security-policy-form";
import { EmptyState, Forbidden } from "@/components/dashboard/states";
import { StationTransfer } from "@/components/dashboard/station-transfer";
import { KofiCard } from "@/components/dashboard/kofi-card";
import { SystemForm } from "@/components/dashboard/system-form";
import { KOFI_PAGE, kofiShown } from "@/lib/services/kofi";
import { PageHeader, Pager } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { buildChannel, CHANNEL_LABELS } from "@/lib/build-channel";
import { can } from "@/lib/auth/permissions";
import { connectStation } from "@/lib/azuracast";
import { getDb } from "@/lib/db";
import { isDemoOwner } from "@/lib/demo/mode";
import { hasStartingPoint } from "@/lib/demo/reset";
import { getEnv } from "@/lib/env";
import { formatDate, formatRelative, formatTime } from "@/lib/format";
import { listBackups, loadBackupSettings, loadBackupState } from "@/lib/services/backups";
import { loadStorageView } from "@/lib/services/storage";
import { securityChecks } from "@/lib/services/security";
import { loadSecurityPolicy } from "@/lib/services/two-factor";
import { loadSystemConfig } from "@/lib/system-config";
import { version } from "@/package.json";

export const metadata: Metadata = { title: "System Settings" };

function uptime(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  return hours >= 24 ? `${Math.floor(hours / 24)} days` : hours >= 1 ? `${hours} hours` : `${Math.max(1, Math.floor(seconds / 60))} minutes`;
}

export default async function SystemPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "system.manage")) return <Forbidden />;
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1);
  const db = await getDb();
  const [health, activity, mediaBytes, system, connection, policy] = await Promise.all([
    db.ping(),
    db.activityLogs.list({}, { page, perPage: 20 }),
    db.mediaAssets.totalBytes(station.id),
    loadSystemConfig(db, station.id),
    connectStation(station.id).catch(() => null),
    loadSecurityPolicy(db),
  ]);
  const [backupSettings, backupState, backups, storage] = await Promise.all([loadBackupSettings(db, station.id), loadBackupState(db, station.id), listBackups(station.id), loadStorageView(db, station.id)]);
  const security = await securityChecks(db, { azuracastUrl: connection?.config.baseUrl ?? null });
  const env = getEnv();
  const https = env.APP_URL.startsWith("https://");
  const engine = DATABASE_ENGINES.find((item) => item.provider === db.provider)?.label;

  const facts: { label: string; value: string; note?: string }[] = [
    { label: "Auvyra", value: version, note: CHANNEL_LABELS[buildChannel()] },
    { label: "Node.js", value: process.versions.node },
    { label: "Database", value: `${engine} ${health.serverVersion ?? ""}`.trim() },
    { label: "Uptime", value: uptime(process.uptime()) },
    { label: "Uploaded media", value: `${(mediaBytes / 1024 / 1024).toFixed(1)} MB` },
  ];

  const checks = [
    { ok: true, label: "Database reachable" },
    { ok: connection !== null, label: connection ? "AzuraCast connected" : "AzuraCast is not connected" },
    { ok: connection?.hasApiKey ?? false, label: connection?.hasApiKey ? "AzuraCast API key stored and encrypted" : "No AzuraCast API key, so station controls are unavailable" },
    { ok: https, label: https ? "Served over HTTPS" : "APP_URL is not HTTPS, so secure cookies are off" },
    { ok: env.TRUST_PROXY, label: env.TRUST_PROXY ? "Rate limits apply per visitor" : "Rate limits are shared by all visitors. Set TRUST_PROXY behind a reverse proxy" },
  ];

  return (
    <>
      <PageHeader title="System Settings" description="Maintenance mode, backups, health checks and moving your station. Keep a copy of your database, uploads and .env file somewhere else too: the docs explain how." />
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {facts.map((fact) => (
          <Card key={fact.label} className="p-4">
            <dt className="text-xs text-muted">{fact.label}</dt>
            <dd className="mt-1 truncate text-sm font-medium">
              {fact.value}
              {fact.note && <span className="block text-xs font-normal text-muted">{fact.note}</span>}
            </dd>
          </Card>
        ))}
      </dl>

      <SystemForm initial={system} />

      {(await isDemoOwner()) && (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle>The demo&apos;s starting point</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <p className="text-muted">
              Only you see this, as the demo&apos;s own owner. Nothing is locked for you. The demo resets on the hour, and visitors&apos; changes go then.
              {(await hasStartingPoint())
                ? " It starts from what you saved. Save again to update it."
                : " It starts from the sample station. Set it up as you'd like visitors to find it, then save it here."}
            </p>
            <div className="flex flex-wrap gap-2">
              <ActionButton action={saveDemoStartingPointAction} variant="default" confirm="Make the demo, as it is now, what every reset brings back?">
                Use this as the demo&apos;s starting point
              </ActionButton>
              {(await hasStartingPoint()) && (
                <ActionButton action={forgetDemoStartingPointAction} variant="ghost" confirm="Go back to the sample station from the next reset?">
                  Go back to the sample station
                </ActionButton>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Health checks</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-2 sm:grid-cols-2">
            {checks.map((check) => (
              <li key={check.label} className="flex items-start gap-2 text-sm">
                {check.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />}
                {check.label}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Security</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5">
          <ul aria-label="Security checks" className="grid gap-2 sm:grid-cols-2">
            {security.map((check) => (
              <li key={check.label} className="flex items-start gap-2 text-sm">
                {check.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />}
                {check.label}
              </li>
            ))}
          </ul>
          <SecurityPolicyForm requireTwoFactor={policy.requireTwoFactor} />
        </CardContent>
      </Card>

      <BackupsCard
        initial={backupSettings}
        timezone={station.timezone}
        lastError={backupState.lastError}
        offsite={{ on: storage.backups, at: backupState.offsiteAt ? `${formatDate(new Date(backupState.offsiteAt), station.timezone)}, ${formatTime(new Date(backupState.offsiteAt), station.timezone)}` : "", error: backupState.offsiteError }}
        files={backups.map((file) => ({ name: file.name, bytes: file.bytes, made: `${formatDate(file.madeAt, station.timezone)}, ${formatTime(file.madeAt, station.timezone)}` }))}
      />

      <StationTransfer />

      <KofiCard shown={await kofiShown(db)} page={KOFI_PAGE} />

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Maintenance</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <ActionButton action={signOutOtherSessionsAction} confirm="Sign out everyone else?">
              Sign out all other sessions
            </ActionButton>
            <ActionButton action={pruneActivityAction} confirm="Delete entries over 90 days old?">
              Clear old activity
            </ActionButton>
          </div>
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Activity history</CardTitle>
        </CardHeader>
        <CardContent>
          {activity.items.length === 0 ? (
            <EmptyState icon={Activity} title="No activity recorded">
              Changes made in the dashboard appear here.
            </EmptyState>
          ) : (
            <ul className="divide-y divide-border">
              {activity.items.map((entry) => (
                <li key={entry.id} className="flex items-baseline justify-between gap-4 py-2 text-sm">
                  <span className="min-w-0 truncate">{entry.summary}</span>
                  <time dateTime={entry.createdAt.toISOString()} className="shrink-0 text-xs text-muted">
                    {formatRelative(entry.createdAt)}
                  </time>
                </li>
              ))}
            </ul>
          )}
          <Pager page={activity.page} totalPages={activity.totalPages} href={(next) => `/dashboard/system?page=${next}`} />
        </CardContent>
      </Card>
    </>
  );
}

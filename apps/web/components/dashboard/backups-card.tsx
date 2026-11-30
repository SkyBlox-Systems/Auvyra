"use client";

import { Button, Card, CardContent, CardHeader, CardTitle, Input, Select } from "@auvyra/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { backupNowAction, deleteBackupAction, saveBackupSettingsAction } from "@/app/dashboard/backup-actions";
import type { FormResult } from "@/lib/forms";
import type { BackupSettings } from "@/lib/services/backups";
import { ActionButton } from "./action-button";
import { Field } from "./ui";

const megabytes = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** Nightly backups: when they run, how many are kept, and the files themselves. */
export function BackupsCard({ initial, files, timezone, lastError, offsite }: { initial: BackupSettings; files: { name: string; bytes: number; made: string }[]; timezone: string; lastError: string; offsite: { on: boolean; at: string; error: string } }) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};

  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle>Backups</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-5">
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            startTransition(async () => {
              const outcome = await saveBackupSettingsAction(values);
              setResult(outcome);
              if (outcome.ok) router.refresh();
            });
          }}
        >
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={values.enabled} onChange={(event) => setValues({ ...values, enabled: event.target.checked })} />
            Make a backup every night
          </label>
          <p className="max-w-2xl text-xs text-muted">
            Each backup is one file with your website, content, schedule, uploaded pictures and listener data. It is kept on this server and can be put back with Import below. It leaves out team accounts, passwords and API keys, so
            also keep a copy of your database and your .env file somewhere else.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:max-w-md">
            <Field label="Time" hint={`In ${timezone} time.`}>
              <Select value={values.hour} onChange={(event) => setValues({ ...values, hour: Number(event.target.value) })}>
                {Array.from({ length: 24 }, (_, hour) => (
                  <option key={hour} value={hour}>
                    {String(hour).padStart(2, "0")}:00
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="How many to keep" hint="The oldest are deleted." error={errors.keep}>
              <Input type="number" min={1} max={60} value={values.keep} onChange={(event) => setValues({ ...values, keep: Number(event.target.value) })} />
            </Field>
          </div>
          {lastError && <p className="text-sm text-danger">Last night&apos;s backup failed: {lastError}</p>}
          {offsite.on && (offsite.error ? <p className="text-sm text-danger">The last copy to S3 storage failed: {offsite.error}</p> : <p className="text-sm text-muted">Each backup is also copied to S3 storage{offsite.at ? `, most recently ${offsite.at}` : ""}. Change it under Storage.</p>)}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? "Saving…" : "Save backup settings"}
            </Button>
            <ActionButton action={backupNowAction}>Back up now</ActionButton>
            {result?.message && (
              <p role="status" className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
                {result.message}
              </p>
            )}
          </div>
        </form>

        {files.length === 0 ? (
          <p className="text-sm text-muted">No backups yet.</p>
        ) : (
          <ul aria-label="Backups" className="divide-y divide-border">
            {files.map((file) => (
              <li key={file.name} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1 basis-48">
                  {file.made}
                  <span className="text-muted"> · {megabytes(file.bytes)}</span>
                </span>
                <Button asChild variant="secondary" size="sm">
                  <a href={`/api/system/backups/${file.name}`} download>
                    Download
                  </a>
                </Button>
                <ActionButton variant="ghost" confirm="Delete this backup?" action={deleteBackupAction.bind(null, file.name)}>
                  Delete
                </ActionButton>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

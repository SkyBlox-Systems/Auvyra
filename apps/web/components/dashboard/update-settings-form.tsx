"use client";

import { Button, Card, CardContent, CardHeader, CardTitle, Input, Select } from "@auvyra/ui";
import { useState, useTransition } from "react";
import { saveUpdateConfigAction } from "@/app/dashboard/updates-actions";
import type { FormResult } from "@/lib/forms";
import { Field } from "./ui";

const clock = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

export function UpdateSettingsForm({
  automatic,
  allowedByServer,
  follow,
  canFollowMain,
  when,
  testerEmail,
  hasInviteCode,
  updateHour,
}: {
  automatic: boolean;
  allowedByServer: boolean;
  follow: "main" | "releases";
  /** Only a development copy can follow main: a public install takes signed releases only. */
  canFollowMain: boolean;
  when: "soon" | "overnight";
  testerEmail: string;
  hasInviteCode: boolean;
  updateHour: number;
}) {
  const [values, setValues] = useState({ automatic, follow, when, testerEmail, inviteCode: "", forgetInviteCode: false });
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const set = (patch: Partial<typeof values>) => setValues((current) => ({ ...current, ...patch }));

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const outcome = await saveUpdateConfigAction(values);
          setResult(outcome);
          if (outcome.ok) set({ inviteCode: "", forgetInviteCode: false });
        });
      }}
    >
      <Card>
        <CardHeader>
          <CardTitle>Settings</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          {!allowedByServer && (
            <p role="status" className="text-sm text-warning">
              Automatic updates are turned off on this server, by AUVYRA_AUTO_UPDATES=false in its .env file. Update now still works.
            </p>
          )}
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-primary"
              disabled={!allowedByServer}
              checked={values.automatic && allowedByServer}
              onChange={(event) => set({ automatic: event.target.checked })}
            />
            <span>
              <span className="block font-medium">Install updates automatically</span>
              <span className="block text-muted">
                Turn this off to update only when you press Update now. The database is backed up before every update, and if the new version
                doesn&apos;t start, the old one comes back.
              </span>
            </span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            {canFollowMain && (
              <Field label="Follow" hint="Every change needs AUVYRA_UPDATE_CHANNEL=main on the updater.">
                <Select value={values.follow} onChange={(event) => set({ follow: event.target.value as typeof values.follow })}>
                  <option value="main">Every change pushed to GitHub</option>
                  <option value="releases">Signed releases only</option>
                </Select>
              </Field>
            )}
            <Field label="Install">
              <Select value={values.when} onChange={(event) => set({ when: event.target.value as typeof values.when })}>
                <option value="soon">As soon as it&apos;s out</option>
                <option value="overnight">
                  Overnight, {clock(updateHour)} to {clock(updateHour + 1)}
                </option>
              </Select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Testing email" hint="Only needed while Auvyra is in testing. Once it is released, leave this empty." error={errors.testerEmail}>
              <Input type="email" value={values.testerEmail} onChange={(event) => set({ testerEmail: event.target.value })} />
            </Field>
            <Field
              label="Invite code"
              hint={hasInviteCode ? "Saved and encrypted. Leave empty to keep it." : "From your private testing email. Public testers leave it empty."}
              error={errors.inviteCode}
            >
              <Input autoComplete="off" maxLength={20} placeholder={hasInviteCode ? "Saved" : "ABCD-2345"} value={values.inviteCode} onChange={(event) => set({ inviteCode: event.target.value })} />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save update settings"}
            </Button>
            {hasInviteCode && (
              <label className="flex items-center gap-2 text-sm text-muted">
                <input type="checkbox" className="size-4 accent-primary" checked={values.forgetInviteCode} onChange={(event) => set({ forgetInviteCode: event.target.checked })} />
                Forget the saved invite code
              </label>
            )}
          </div>
          {result?.message && (
            <p role="status" className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
              {result.message}
            </p>
          )}
        </CardContent>
      </Card>
    </form>
  );
}

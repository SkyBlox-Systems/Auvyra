"use client";

import { Button, Input, Select, Textarea } from "@auvyra/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { removeLiveAccountAction, saveLiveConfigAction } from "@/app/dashboard/live-actions";
import type { FormResult } from "@/lib/forms";
import { DESK_PARTS, type DeskOptions } from "@/lib/live/options";
import type { LiveAccount, LiveConfig, LiveDetected } from "@/lib/services/live";
import { ActionButton } from "./action-button";
import { Field } from "./ui";

/** Whether presenters may go live from the Auvyra Live app, and where the app connects. */
export function LiveSettingsForm({ initial, detected, defaultHost, accounts }: { initial: LiveConfig; detected: LiveDetected; defaultHost: string; accounts: LiveAccount[] }) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const desk = values.desk;
  const setDesk = (patch: Partial<DeskOptions>) => setValues((current) => ({ ...current, desk: { ...current.desk, ...patch } }));
  const differs = detected.state === "ok" && ((detected.port !== null && detected.port !== values.port) || (detected.mount !== null && detected.mount !== values.mount));

  return (
    <div className="mt-4 grid gap-5">
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(async () => {
            const outcome = await saveLiveConfigAction(values);
            setResult(outcome);
            if (outcome.ok) router.refresh();
          });
        }}
      >
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-primary" checked={values.enabled} onChange={(event) => setValues({ ...values, enabled: event.target.checked })} />
          Let presenters go live from the Auvyra Live app
        </label>

        {detected.state === "ok" && !detected.enabled && (
          <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">AzuraCast is not accepting live DJs for this station. In AzuraCast, open the station, Edit Profile, then Streamers/DJs, and allow streamers.</p>
        )}
        {detected.state === "unknown" && (
          <p className="text-xs text-muted">Your AzuraCast API key cannot read the DJ port, so check it by hand: in AzuraCast, open Streamer/DJ Accounts and look under Connection Information.</p>
        )}
        {detected.state === "error" && <p className="text-xs text-muted">AzuraCast could not be asked for the DJ port: {detected.message}</p>}

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Server" hint={`Empty uses ${defaultHost || "AzuraCast's address"}.`} error={errors.host}>
            <Input placeholder={defaultHost} value={values.host} onChange={(event) => setValues({ ...values, host: event.target.value })} />
          </Field>
          <Field label="DJ port" error={errors.port}>
            <Input type="number" min={1} max={65535} value={values.port} onChange={(event) => setValues({ ...values, port: Number(event.target.value) })} />
          </Field>
          <Field label="Mount name" error={errors.mount}>
            <Input value={values.mount} onChange={(event) => setValues({ ...values, mount: event.target.value })} />
          </Field>
        </div>
        {differs && detected.state === "ok" && (
          <div>
            <Button type="button" variant="outline" size="sm" onClick={() => setValues({ ...values, port: detected.port ?? values.port, mount: detected.mount ?? values.mount })}>
              Use what AzuraCast says: port {detected.port ?? values.port}, mount {detected.mount ?? values.mount}
            </Button>
          </div>
        )}
        <p className="text-xs text-muted">
          The DJ port must be reachable from presenters&apos; computers, so open it in your server&apos;s firewall. Each presenter gets their own DJ account in AzuraCast the first time they go live. They never see its password.
        </p>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={values.otherSoftware} onChange={(event) => setValues({ ...values, otherSoftware: event.target.checked })} />
          <span>
            Let presenters use other programs too
            <span className="block text-xs text-muted">Their Go Live page shows the connection details of their own DJ account, for BUTT, Mixxx and the like. Untick to keep those out of sight, so only the app can be used.</span>
          </span>
        </label>

        <fieldset className="mt-2 grid gap-3 rounded-lg border border-border p-4">
          <legend className="px-1 text-sm font-medium">Customise the desk</legend>
          <p className="text-xs text-muted">What every presenter at this station sees in the Auvyra Live app. A part you switch off is not shown at all.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {DESK_PARTS.map(([key, label, hint]) => (
              <label key={key} className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={desk[key]} onChange={(event) => setDesk({ [key]: event.target.checked })} />
                <span>
                  {label}
                  <span className="block text-xs text-muted">{hint}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Sound quality">
              <Select value={desk.bitrate} onChange={(event) => setDesk({ bitrate: Number(event.target.value) as DeskOptions["bitrate"] })}>
                <option value={0}>Each presenter chooses</option>
                {[128, 192, 256, 320].map((rate) => (
                  <option key={rate} value={rate}>
                    Everyone at {rate} kbps
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Track names for listeners">
              <Select value={desk.trackNames} onChange={(event) => setDesk({ trackNames: event.target.value as DeskOptions["trackNames"] })}>
                <option value="choose">Each presenter chooses</option>
                <option value="always">Always sent</option>
                <option value="never">Never sent</option>
              </Select>
            </Field>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={desk.branding} onChange={(event) => setDesk({ branding: event.target.checked })} />
            <span>
              Use the station&apos;s colours and logo
              <span className="block text-xs text-muted">Otherwise the desk has Auvyra&apos;s own look.</span>
            </span>
          </label>
          <Field label="A note for presenters" hint="Optional. Shown at the top of every desk: house rules, the studio phone number." error={errors["desk.notice"]}>
            <Textarea rows={2} maxLength={300} value={desk.notice} onChange={(event) => setDesk({ notice: event.target.value })} />
          </Field>
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? "Saving…" : "Save live settings"}
          </Button>
          {result?.message && (
            <p role="status" className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
              {result.message}
            </p>
          )}
        </div>
      </form>

      {accounts.length > 0 && (
        <div>
          <h3 className="text-sm font-medium">DJ accounts made for the app</h3>
          <ul aria-label="DJ accounts made for the app" className="mt-2 divide-y divide-border">
            {accounts.map((account) => (
              <li key={account.userId} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1 basis-40">
                  {account.name || "A team member"} <span className="font-mono text-xs text-muted">{account.username}</span>
                </span>
                <ActionButton variant="ghost" confirm="Remove this DJ account?" action={removeLiveAccountAction.bind(null, account.userId)}>
                  Remove
                </ActionButton>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

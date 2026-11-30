"use client";

import { Button, Card, CardContent, CardHeader, CardTitle, Input, Select, Textarea } from "@auvyra/ui";
import { useState, useSyncExternalStore, useTransition } from "react";
import { saveSystemSettingsAction } from "@/app/dashboard/site-actions";
import { fromLocalInput, toLocalInput } from "@/lib/format";
import type { FormResult } from "@/lib/forms";
import { maintenanceStatus, RETENTION_DAYS, STORAGE_LIMITS_GB, type SystemConfig } from "@/lib/system-config";
import { Field } from "./ui";

const subscribeNever = () => () => undefined;

/** Where the saved settings stand right now, so a schedule that has run out is not mistaken for one that is on. */
function MaintenanceState({ maintenance }: { maintenance: SystemConfig["maintenance"] }) {
  // The time and the reader's own date format only exist in the browser.
  const inBrowser = useSyncExternalStore(subscribeNever, () => true, () => false);
  if (!inBrowser) return null;
  const status = maintenanceStatus(maintenance);
  const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  const text = {
    off: null,
    on: maintenance.endsAt ? `On now. The site reopens ${when(maintenance.endsAt)}.` : "On now. Visitors see the maintenance page.",
    scheduled: `Scheduled. It starts ${when(maintenance.startsAt)}.`,
    ended: `Finished ${when(maintenance.endsAt)}. The site is open again.`,
  }[status];
  return text ? <p role="status" className={status === "on" ? "text-sm font-medium text-warning" : "text-sm text-muted"}>{text}</p> : null;
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-primary" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

export function SystemForm({ initial }: { initial: SystemConfig }) {
  const [values, setValues] = useState(initial);
  /** What is in force, as opposed to what is being typed. */
  const [saved, setSaved] = useState(initial.maintenance);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const update = <Key extends keyof SystemConfig>(key: Key, patch: Partial<SystemConfig[Key]>) => setValues((current) => ({ ...current, [key]: { ...current[key], ...patch } }));

  return (
    <form
      className="mt-4 grid gap-4 lg:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        const submitted = values;
        startTransition(async () => {
          const outcome = await saveSystemSettingsAction(submitted);
          setResult(outcome);
          if (outcome.ok) setSaved(submitted.maintenance);
        });
      }}
    >
      <Card>
        <CardHeader>
          <CardTitle>Maintenance mode</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <Toggle label="Take the public website offline" checked={values.maintenance.enabled} onChange={(enabled) => update("maintenance", { enabled })} />
          <p className="text-xs text-muted">Visitors see your message. You can still see the site while signed in.</p>
          <MaintenanceState maintenance={saved} />
          <Field label="Message for visitors" error={errors["maintenance.message"]}>
            <Textarea maxLength={280} rows={2} value={values.maintenance.message} onChange={(event) => update("maintenance", { message: event.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Starts" hint="Optional. Empty means straight away." error={errors["maintenance.startsAt"]}>
              <Input type="datetime-local" value={values.maintenance.startsAt ? toLocalInput(values.maintenance.startsAt) : ""} onChange={(event) => update("maintenance", { startsAt: event.target.value ? fromLocalInput(event.target.value) : "" })} />
            </Field>
            <Field label="Ends" hint="Optional. The site reopens by itself." error={errors["maintenance.endsAt"]}>
              <Input type="datetime-local" value={values.maintenance.endsAt ? toLocalInput(values.maintenance.endsAt) : ""} onChange={(event) => update("maintenance", { endsAt: event.target.value ? fromLocalInput(event.target.value) : "" })} />
            </Field>
          </div>
          <Toggle label="Keep the radio playing for visitors" checked={values.maintenance.keepPlayer} onChange={(keepPlayer) => update("maintenance", { keepPlayer })} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Search engines and sharing</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <Toggle label="Let search engines list this website" checked={values.seo.allowIndexing} onChange={(allowIndexing) => update("seo", { allowIndexing })} />
          <Field label="Site description" hint="Used in search results. Your tagline is used if this is empty." error={errors["seo.description"]}>
            <Input maxLength={200} value={values.seo.description} onChange={(event) => update("seo", { description: event.target.value })} />
          </Field>
          <Field label="Share image URL" hint="Shown when someone shares your site." error={errors["seo.shareImageUrl"]}>
            <Input type="url" placeholder="https://" value={values.seo.shareImageUrl} onChange={(event) => update("seo", { shareImageUrl: event.target.value })} />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Website analytics</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <p className="text-xs text-muted">These send visitor data to the service you choose, and you may need a cookie notice for Google Analytics.</p>
          <Field label="Plausible domain" error={errors["analytics.plausibleDomain"]}>
            <Input placeholder="example.com" value={values.analytics.plausibleDomain} onChange={(event) => update("analytics", { plausibleDomain: event.target.value })} />
          </Field>
          <Field label="Google Analytics measurement ID" error={errors["analytics.googleId"]}>
            <Input placeholder="G-ABC123" value={values.analytics.googleId} onChange={(event) => update("analytics", { googleId: event.target.value })} />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Data retention</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <Field label="Keep listener history for">
            <Select
              value={values.retention.listenerDays}
              onChange={(event) => update("retention", { listenerDays: Number(event.target.value) as SystemConfig["retention"]["listenerDays"] })}
            >
              {RETENTION_DAYS.map((days) => (
                <option key={days} value={days}>
                  {days} days
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Keep the song log for">
            <Select
              value={values.retention.playDays}
              onChange={(event) => update("retention", { playDays: Number(event.target.value) as SystemConfig["retention"]["playDays"] })}
            >
              {RETENTION_DAYS.map((days) => (
                <option key={days} value={days}>
                  {days} days
                </option>
              ))}
            </Select>
          </Field>
          <p className="text-xs text-muted">Older readings are deleted automatically.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Listening on this website</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <Toggle
            label="Pass a plain http stream through this website, so it plays"
            checked={values.streaming.passThrough}
            onChange={(passThrough) => update("streaming", { passThrough })}
          />
          <p className="text-xs text-muted">
            Browsers won&apos;t play an http stream on an https website. When this is on and your AzuraCast stream is http, listeners get it through
            this website instead. It only happens when it&apos;s needed, but each of those listeners then uses this server&apos;s bandwidth as well as
            AzuraCast&apos;s, and AzuraCast counts them all as coming from here. Giving AzuraCast its own https address is better when you can.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Media Library</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <Field label="Space for uploads" hint="Pictures uploaded or imported stop being accepted once the Media Library holds this much.">
            <Select value={values.storage.mediaLimitGb} onChange={(event) => update("storage", { mediaLimitGb: Number(event.target.value) })}>
              {STORAGE_LIMITS_GB.map((size) => (
                <option key={size} value={size}>
                  {size === 0 ? "No limit" : `${size} GB`}
                </option>
              ))}
            </Select>
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Listener messages</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <Toggle label="Publish shoutouts and comments without waiting for approval" checked={values.moderation.autoApprove} onChange={(autoApprove) => update("moderation", { autoApprove })} />
          <Field label="Blocked words" hint="Separate them with commas or spaces. Anything containing one is hidden, even with the option above." error={errors["moderation.blockedWords"]}>
            <Textarea rows={3} value={values.moderation.blockedWords} onChange={(event) => update("moderation", { blockedWords: event.target.value })} />
          </Field>
        </CardContent>
      </Card>

      <div className="flex items-center gap-3 lg:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save system settings"}
        </Button>
        {result?.message && (
          <p role="status" className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
            {result.message}
          </p>
        )}
      </div>
    </form>
  );
}

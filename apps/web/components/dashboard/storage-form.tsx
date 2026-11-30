"use client";

import { Button, Card, CardContent, CardHeader, CardTitle, Input } from "@auvyra/ui";
import { useState, useTransition } from "react";
import { saveStorageAction, testStorageAction } from "@/app/dashboard/storage-actions";
import type { FormResult } from "@/lib/forms";
import type { StorageView } from "@/lib/services/storage";
import { Field } from "./ui";

function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>
        {label}
        <span className="block text-xs text-muted">{hint}</span>
      </span>
    </label>
  );
}

/** The S3-compatible storage settings. The secret is never sent back: leave it empty to keep it. */
export function StorageForm({ initial }: { initial: StorageView }) {
  const [values, setValues] = useState({ ...initial, secret: "" });
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const set = <Key extends keyof typeof values>(key: Key, value: (typeof values)[Key]) => setValues((current) => ({ ...current, [key]: value }));
  const run = (action: typeof saveStorageAction) => startTransition(async () => setResult(await action(values)));

  return (
    <form
      className="grid max-w-3xl gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        run(saveStorageAction);
      }}
    >
      <Card>
        <CardHeader>
          <CardTitle>Bucket</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <Field label="Endpoint" hint="Such as https://s3.eu-west-2.amazonaws.com, or your provider's S3 address." error={errors.endpoint}>
            <Input type="url" value={values.endpoint} onChange={(event) => set("endpoint", event.target.value)} placeholder="https://" />
          </Field>
          <Field label="Region" hint="Such as eu-west-2. Leave empty for providers that don't use one, like Cloudflare R2." error={errors.region}>
            <Input value={values.region} onChange={(event) => set("region", event.target.value)} />
          </Field>
          <Field label="Bucket" error={errors.bucket}>
            <Input value={values.bucket} onChange={(event) => set("bucket", event.target.value)} autoComplete="off" />
          </Field>
          <Field label="Folder in the bucket" hint="Optional. Lets one bucket hold more than one station." error={errors.prefix}>
            <Input value={values.prefix} onChange={(event) => set("prefix", event.target.value)} placeholder="auvyra" />
          </Field>
          <Field label="Access key" error={errors.accessKeyId}>
            <Input value={values.accessKeyId} onChange={(event) => set("accessKeyId", event.target.value)} autoComplete="off" />
          </Field>
          <Field label="Secret" hint={initial.hasSecret ? "Saved. Leave empty to keep it." : "Stored encrypted, and never shown again."} error={errors.secret}>
            <Input type="password" value={values.secret} onChange={(event) => set("secret", event.target.value)} autoComplete="new-password" placeholder={initial.hasSecret ? "••••••••" : ""} />
          </Field>
          <div className="sm:col-span-2">
            <Toggle
              label="Use path-style addresses"
              hint="Leave on for MinIO, Backblaze B2 and most providers. Turn off only if yours needs the bucket name in the host name."
              checked={values.pathStyle}
              onChange={(pathStyle) => set("pathStyle", pathStyle)}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>What to keep there</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <Toggle
            label="The Media Library's pictures"
            hint="New uploads, imports and presenter photos go to the bucket. Pictures are still served from this website, so the bucket can stay private."
            checked={values.media}
            onChange={(media) => set("media", media)}
          />
          <Toggle
            label="A copy of each backup"
            hint="Each nightly backup, and each one made by hand, is copied to the bucket too, keeping the same number as on the server."
            checked={values.backups}
            onChange={(backups) => set("backups", backups)}
          />
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Checking…" : "Save"}
        </Button>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => run(testStorageAction)}>
          Test connection
        </Button>
        {result?.message && (
          <p role={result.ok ? "status" : "alert"} className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
            {result.message}
          </p>
        )}
      </div>
    </form>
  );
}

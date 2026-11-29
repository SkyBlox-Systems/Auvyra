"use client";

import { Button, Card, CardContent, Input, Select, Textarea } from "@auvyra/ui";
import { useState, useTransition } from "react";
import { saveStationAction } from "@/app/dashboard/radio-actions";
import type { FormResult } from "@/lib/forms";
import { SocialLinksEditor, type SocialLinkValue } from "./form-parts";
import { Field } from "./ui";

interface Values {
  name: string;
  slug: string;
  description: string;
  timezone: string;
  socialLinks: SocialLinkValue[];
}

export function StationForm({ initial, timezones }: { initial: Values; timezones: string[] }) {
  const [values, setValues] = useState(initial);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const set = <Key extends keyof Values>(key: Key, value: Values[Key]) =>
    setValues((current) => ({ ...current, [key]: value }));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => setResult(await saveStationAction(values)));
  }

  return (
    <form onSubmit={submit} className="max-w-2xl">
      <Card>
        <CardContent className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Station name" error={errors.name}>
              <Input required maxLength={120} value={values.name} onChange={(event) => set("name", event.target.value)} />
            </Field>
            <Field label="Address name" hint="Lowercase letters, numbers and hyphens." error={errors.slug}>
              <Input required value={values.slug} onChange={(event) => set("slug", event.target.value)} />
            </Field>
          </div>
          <Field label="Description" error={errors.description}>
            <Textarea maxLength={500} value={values.description} onChange={(event) => set("description", event.target.value)} />
          </Field>
          <Field label="Time zone" hint="Used for the schedule and timestamps across the dashboard." error={errors.timezone}>
            <Select value={values.timezone} onChange={(event) => set("timezone", event.target.value)}>
              {timezones.map((zone) => (
                <option key={zone}>{zone}</option>
              ))}
            </Select>
          </Field>
          <div>
            <p className="mb-1.5 text-sm font-medium">Social links</p>
            <SocialLinksEditor value={values.socialLinks} onChange={(links) => set("socialLinks", links)} />
            {Object.keys(errors).some((key) => key.startsWith("socialLinks")) && (
              <p className="mt-1.5 text-sm text-danger">Each link needs a full address starting with https://</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save settings"}
            </Button>
            {result?.message && (
              <p role="status" className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
                {result.message}
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    </form>
  );
}

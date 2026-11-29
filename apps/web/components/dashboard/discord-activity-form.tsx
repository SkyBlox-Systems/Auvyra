"use client";

import { Button, Card, CardContent, Input } from "@auvyra/ui";
import { useState, useTransition } from "react";
import { saveDiscordActivityAction } from "@/app/dashboard/discord-activity-actions";
import type { FormResult } from "@/lib/forms";
import { Field } from "./ui";

export interface DiscordMappings {
  /** The station's website, for Discord's "/" mapping. */
  site: string | null;
  siteIsHttps: boolean;
  /** The AzuraCast stream's host, for the "/stream" mapping. */
  stream: string | null;
  streamIsHttps: boolean;
}

export function DiscordActivityForm({ enabled, applicationId, hasSecret, mappings }: { enabled: boolean; applicationId: string; hasSecret: boolean; mappings: DiscordMappings }) {
  const [values, setValues] = useState({ enabled, applicationId, clientSecret: "" });
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const set = (patch: Partial<typeof values>) => setValues((current) => ({ ...current, ...patch }));

  return (
    <form
      className="mt-4"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const outcome = await saveDiscordActivityAction(values);
          setResult(outcome);
          if (outcome.ok) set({ clientSecret: "" });
        });
      }}
    >
      <Card>
        <CardContent className="grid gap-4">
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={values.enabled} onChange={(event) => set({ enabled: event.target.checked })} />
            <span>
              <span className="block font-medium">Turn on the Discord Activity</span>
              <span className="block text-muted">People in a Discord call or chat can open your station and listen together. While they do, their profile shows what they&apos;re listening to.</span>
            </span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Application ID" hint="From your app's General Information page in the Discord Developer Portal." error={errors.applicationId}>
              <Input inputMode="numeric" autoComplete="off" value={values.applicationId} onChange={(event) => set({ applicationId: event.target.value })} />
            </Field>
            <Field label="Client secret" hint={hasSecret ? "Saved and encrypted. Leave empty to keep it." : "From the OAuth2 page. Needed for the listening status on profiles."} error={errors.clientSecret}>
              <Input type="password" autoComplete="off" value={values.clientSecret} onChange={(event) => set({ clientSecret: event.target.value })} />
            </Field>
          </div>

          <div className="grid gap-2 rounded-md border border-border p-3 text-sm">
            <p className="font-medium">In the Discord Developer Portal, under Activities, URL Mappings, add these two:</p>
            <table className="w-full text-left">
              <thead className="text-xs text-muted">
                <tr>
                  <th scope="col" className="py-1 pr-4 font-medium">Prefix</th>
                  <th scope="col" className="py-1 font-medium">Target</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                <tr>
                  <td className="py-1 pr-4">/stream</td>
                  <td className="py-1 break-all select-all">{mappings.stream ?? "Connect AzuraCast first"}</td>
                </tr>
                <tr>
                  <td className="py-1 pr-4">/</td>
                  <td className="py-1 break-all select-all">{mappings.site ?? "Set APP_URL"}</td>
                </tr>
              </tbody>
            </table>
            {!mappings.siteIsHttps && <p className="text-warning">Discord only loads Activities over HTTPS, and APP_URL isn&apos;t an https:// address.</p>}
            {mappings.stream && !mappings.streamIsHttps && <p className="text-warning">Your stream is served over plain http. Discord&apos;s proxy may refuse it; serve AzuraCast over HTTPS.</p>}
            <p className="text-muted">Also tick Enable Activities under Activities, Settings, and choose the platforms. The Discord Activity docs have the full steps.</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save Discord Activity"}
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

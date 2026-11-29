"use client";

import { Badge, Button, Card, CardContent, Input, Select } from "@auvyra/ui";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { removeWebhookAction, saveWebhookAction, testWebhookAction } from "@/app/dashboard/webhook-actions";
import type { FormResult } from "@/lib/forms";
import { WEBHOOK_EVENTS, WEBHOOK_FORMATS, type WebhookEvent } from "@/lib/webhook-events";
import { Field } from "./ui";

export interface SavedWebhook {
  id: string;
  name: string;
  format: "discord" | "json";
  events: WebhookEvent[];
  hasUrl: boolean;
}

const EVENT_KEYS = Object.keys(WEBHOOK_EVENTS) as WebhookEvent[];

function WebhookCard({ saved, onSaved, onCancel }: { saved: SavedWebhook | null; onSaved?: () => void; onCancel?: () => void }) {
  const router = useRouter();
  const [values, setValues] = useState({ name: saved?.name ?? "Discord", format: saved?.format ?? ("discord" as const), events: saved?.events ?? EVENT_KEYS, url: "" });
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};

  const run = (action: () => Promise<FormResult>, after?: (outcome: FormResult) => void) =>
    startTransition(async () => {
      const outcome = await action();
      setResult(outcome);
      after?.(outcome);
    });

  return (
    <Card>
      <CardContent className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" error={errors.name}>
            <Input required maxLength={60} value={values.name} onChange={(event) => setValues({ ...values, name: event.target.value })} />
          </Field>
          <Field label="Sends to">
            <Select value={values.format} onChange={(event) => setValues({ ...values, format: event.target.value as SavedWebhook["format"] })}>
              {Object.entries(WEBHOOK_FORMATS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field
          label="Webhook address"
          hint={saved?.hasUrl ? "Saved and encrypted. Leave empty to keep it." : values.format === "discord" ? "In Discord: channel settings, Integrations, Webhooks, then Copy Webhook URL." : "Your app gives you this address. It works like a password."}
          error={errors.url}
        >
          <Input type="password" autoComplete="off" placeholder="https://" value={values.url} onChange={(event) => setValues({ ...values, url: event.target.value })} />
        </Field>
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">Announce when</legend>
          {EVENT_KEYS.map((event) => (
            <label key={event} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={values.events.includes(event)}
                onChange={(change) => setValues({ ...values, events: change.target.checked ? [...values.events, event] : values.events.filter((item) => item !== event) })}
              />
              {WEBHOOK_EVENTS[event]}
            </label>
          ))}
        </fieldset>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            disabled={pending}
            onClick={() =>
              run(
                () => saveWebhookAction({ id: saved?.id ?? null, ...values }),
                (outcome) => {
                  if (!outcome.ok) return;
                  setValues((current) => ({ ...current, url: "" }));
                  router.refresh();
                  onSaved?.();
                },
              )
            }
          >
            {pending ? "Saving…" : "Save webhook"}
          </Button>
          {saved && (
            <>
              <Button type="button" variant="secondary" disabled={pending} onClick={() => run(() => testWebhookAction(saved.id))}>
                Send a test
              </Button>
              <Button type="button" variant="ghost" disabled={pending} onClick={() => run(() => removeWebhookAction(saved.id), (outcome) => outcome.ok && router.refresh())}>
                Remove
              </Button>
            </>
          )}
          {onCancel && (
            <Button type="button" variant="ghost" disabled={pending} onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
        {result?.message && (
          <p role="status" className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
            {result.message}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/** Announcements for Discord or any app that takes a webhook, such as Zapier or Make. */
export function WebhooksForm({ saved }: { saved: SavedWebhook[] }) {
  const [adding, setAdding] = useState(saved.length === 0);
  const [added, setAdded] = useState(false);
  return (
    <div className="mt-4 grid gap-4">
      {added && (
        <p role="status" className="text-sm text-success">
          Webhook saved. Send a test to check it.
        </p>
      )}
      {saved.map((hook) => (
        <div key={hook.id} className="grid gap-2">
          <p className="flex items-center gap-2 text-sm font-medium">
            {hook.name} <Badge>{WEBHOOK_FORMATS[hook.format]}</Badge>
          </p>
          <WebhookCard saved={hook} />
        </div>
      ))}
      {adding ? (
        <WebhookCard
          saved={null}
          onSaved={() => {
            setAdding(false);
            setAdded(true);
          }}
          onCancel={saved.length > 0 ? () => setAdding(false) : undefined}
        />
      ) : (
        saved.length < 5 && (
          <Button
            type="button"
            variant="secondary"
            className="w-fit"
            onClick={() => {
              setAdding(true);
              setAdded(false);
            }}
          >
            <Plus aria-hidden="true" /> Add a webhook
          </Button>
        )
      )}
    </div>
  );
}

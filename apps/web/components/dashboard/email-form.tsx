"use client";

import { Button, Card, CardContent, Input, Select } from "@auvyra/ui";
import { useState, useTransition } from "react";
import { removeEmailSettingsAction, saveEmailSettingsAction, sendTestEmailAction } from "@/app/dashboard/email-actions";
import type { FormResult } from "@/lib/forms";
import { Field } from "./ui";

export interface SavedEmail {
  host: string;
  port: number;
  security: "starttls" | "tls" | "none";
  username: string;
  fromName: string;
  fromEmail: string;
  perMinute: number;
  hasPassword: boolean;
}

const SECURITY = { starttls: "STARTTLS, usually port 587", tls: "TLS, usually port 465", none: "None, for a relay on your own network" };

const BLANK: Omit<SavedEmail, "hasPassword"> = { host: "", port: 587, security: "starttls", username: "", fromName: "", fromEmail: "", perMinute: 120 };

export function EmailForm({ saved, stationName }: { saved: SavedEmail | null; stationName: string }) {
  const [values, setValues] = useState({ ...BLANK, fromName: stationName, ...saved, password: "" });
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const set = (patch: Partial<typeof values>) => setValues((current) => ({ ...current, ...patch }));

  function save(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const outcome = await saveEmailSettingsAction(values);
      setResult(outcome);
      if (outcome.ok) set({ password: "" });
    });
  }

  return (
    <form onSubmit={save} className="mt-4">
      <Card>
        <CardContent className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem]">
            <Field label="Mail server" error={errors.host}>
              <Input required placeholder="smtp.example.com" value={values.host} onChange={(event) => set({ host: event.target.value })} />
            </Field>
            <Field label="Port" error={errors.port}>
              <Input required type="number" min={1} max={65535} value={values.port} onChange={(event) => set({ port: Number(event.target.value) })} />
            </Field>
          </div>
          <Field label="Security">
            <Select value={values.security} onChange={(event) => set({ security: event.target.value as SavedEmail["security"] })}>
              {Object.entries(SECURITY).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Username" hint="Leave empty if your server needs no sign-in." error={errors.username}>
              <Input autoComplete="off" value={values.username} onChange={(event) => set({ username: event.target.value })} />
            </Field>
            <Field label="Password" hint={saved?.hasPassword ? "Saved and encrypted. Leave empty to keep it." : "Encrypted before it is stored."} error={errors.password}>
              <Input type="password" autoComplete="new-password" value={values.password} onChange={(event) => set({ password: event.target.value })} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="From name" error={errors.fromName}>
              <Input required maxLength={120} value={values.fromName} onChange={(event) => set({ fromName: event.target.value })} />
            </Field>
            <Field label="From address" hint="Use an address your mail server may send from." error={errors.fromEmail}>
              <Input required type="email" value={values.fromEmail} onChange={(event) => set({ fromEmail: event.target.value })} />
            </Field>
          </div>
          <Field label="Most emails per minute" hint="Check your provider's limit. Newsletters are paced to stay under it." error={errors.perMinute}>
            <Input required type="number" min={1} max={6000} value={values.perMinute} onChange={(event) => set({ perMinute: Number(event.target.value) })} />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save email settings"}
            </Button>
            {saved && (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      // Whatever is on screen is what gets tested.
                      const saved = await saveEmailSettingsAction(values);
                      setResult(saved.ok ? await sendTestEmailAction() : saved);
                    })
                  }
                >
                  Send a test email to me
                </Button>
                <Button type="button" variant="ghost" disabled={pending} onClick={() => startTransition(async () => setResult(await removeEmailSettingsAction()))}>
                  Turn off email
                </Button>
              </>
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

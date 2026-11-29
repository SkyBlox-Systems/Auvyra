"use client";

import { Button, Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import { useState, useTransition } from "react";
import { saveEmailPreferencesAction } from "@/app/dashboard/email-actions";
import type { FormResult } from "@/lib/forms";

export function NotificationPreferences({ options, initial, emailReady }: { options: { kind: string; label: string }[]; initial: Record<string, boolean | undefined>; emailReady: boolean }) {
  const [values, setValues] = useState(initial);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <Card className="mt-4 max-w-md">
      <CardHeader>
        <CardTitle>Email me about</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {!emailReady && <p className="text-sm text-muted">Your station has no mail server yet, so these only show in the bell for now.</p>}
        {options.map(({ kind, label }) => (
          <label key={kind} className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={values[kind] === true} onChange={(event) => setValues({ ...values, [kind]: event.target.checked })} />
            {label}
          </label>
        ))}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" disabled={pending} onClick={() => startTransition(async () => setResult(await saveEmailPreferencesAction(values)))}>
            {pending ? "Saving…" : "Save"}
          </Button>
          {result?.message && (
            <p role="status" className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
              {result.message}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

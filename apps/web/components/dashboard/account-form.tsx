"use client";

import { Button, Card, CardContent, Input } from "@auvyra/ui";
import { useState, useTransition } from "react";
import { changePasswordAction } from "@/app/dashboard/admin-actions";
import type { FormResult } from "@/lib/forms";
import { Field } from "./ui";

export function AccountForm() {
  const [values, setValues] = useState({ current: "", next: "" });
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};

  return (
    <form
      className="max-w-md"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const outcome = await changePasswordAction(values);
          setResult(outcome);
          if (outcome.ok) setValues({ current: "", next: "" });
        });
      }}
    >
      <Card>
        <CardContent className="grid gap-4">
          <Field label="Current password" error={errors.current}>
            <Input required type="password" autoComplete="current-password" value={values.current} onChange={(event) => setValues({ ...values, current: event.target.value })} />
          </Field>
          <Field label="New password" hint="At least 12 characters. This signs you out everywhere else." error={errors.next}>
            <Input required type="password" autoComplete="new-password" minLength={12} maxLength={128} value={values.next} onChange={(event) => setValues({ ...values, next: event.target.value })} />
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Change password"}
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

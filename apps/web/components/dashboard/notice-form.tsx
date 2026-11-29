"use client";

import { Button, Card, CardContent, Input, Textarea } from "@auvyra/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveNoticeAction } from "@/app/dashboard/notice-actions";
import { fromLocalInput, toLocalInput } from "@/lib/format";
import type { FormResult } from "@/lib/forms";
import { NOTICE_ROLES, type NoticeRole as Role } from "@/lib/notice-roles";
import { Field } from "./ui";

export interface NoticeValues {
  id: string | null;
  title: string;
  body: string;
  roles: Role[];
  expiresAt: string | null;
}

export function NoticeForm({ initial }: { initial: NoticeValues }) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};

  return (
    <form
      className="max-w-2xl"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const outcome = await saveNoticeAction(initial.id, { title: values.title, body: values.body, roles: values.roles, expiresAt: values.expiresAt });
          setResult(outcome);
          if (outcome.ok && !initial.id) {
            setValues({ id: null, title: "", body: "", roles: [], expiresAt: null });
            router.refresh();
          }
        });
      }}
    >
      <Card>
        <CardContent className="grid gap-4">
          <Field label="Title" error={errors.title}>
            <Input required maxLength={120} value={values.title} onChange={(event) => setValues({ ...values, title: event.target.value })} />
          </Field>
          <Field label="Message" error={errors.body}>
            <Textarea rows={4} maxLength={2000} value={values.body} onChange={(event) => setValues({ ...values, body: event.target.value })} />
          </Field>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Who sees it</legend>
            <p className="text-xs text-muted">Leave everything unticked for the whole team. Owners always see every notice.</p>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {(Object.keys(NOTICE_ROLES) as Role[]).map((role) => (
                <label key={role} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={values.roles.includes(role)}
                    onChange={(event) => setValues({ ...values, roles: event.target.checked ? [...values.roles, role] : values.roles.filter((item) => item !== role) })}
                  />
                  {NOTICE_ROLES[role]}
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="Take it down on" hint="Optional. Leave empty to keep it up until you delete it." error={errors.expiresAt}>
            <Input type="datetime-local" value={values.expiresAt ? toLocalInput(values.expiresAt) : ""} onChange={(event) => setValues({ ...values, expiresAt: event.target.value ? fromLocalInput(event.target.value) : null })} />
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : initial.id ? "Save notice" : "Post notice"}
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

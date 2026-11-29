"use client";

import { Button, Card, CardContent, Input, Select } from "@auvyra/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addAnnouncementAction } from "@/app/dashboard/seasonal-actions";
import { ANNOUNCEMENT_AUDIENCES, type Announcement } from "@/lib/announcements";
import { fromLocalInput, toLocalInput } from "@/lib/format";
import type { FormResult } from "@/lib/forms";
import { Field } from "./ui";

type Values = Omit<Announcement, "id">;

const EMPTY: Values = { text: "", href: "", audience: "visitors", startsAt: "", endsAt: "" };

export function AnnouncementForm() {
  const router = useRouter();
  const [values, setValues] = useState(EMPTY);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};

  return (
    <form
      className="max-w-2xl"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const outcome = await addAnnouncementAction(values);
          setResult(outcome);
          if (outcome.ok) {
            setValues(EMPTY);
            router.refresh();
          }
        });
      }}
    >
      <Card>
        <CardContent className="grid gap-4">
          <Field label="Announcement" error={errors.text}>
            <Input required maxLength={200} value={values.text} onChange={(event) => setValues({ ...values, text: event.target.value })} />
          </Field>
          <Field label="Link" hint="Optional. A path such as /events, or a full address." error={errors.href}>
            <Input maxLength={2048} placeholder="/events" value={values.href} onChange={(event) => setValues({ ...values, href: event.target.value })} />
          </Field>
          <Field label="Who sees it">
            <Select value={values.audience} onChange={(event) => setValues({ ...values, audience: event.target.value as Values["audience"] })}>
              {(Object.keys(ANNOUNCEMENT_AUDIENCES) as Values["audience"][]).map((key) => (
                <option key={key} value={key}>
                  {ANNOUNCEMENT_AUDIENCES[key]}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Appears" hint="Optional. Empty means straight away." error={errors.startsAt}>
              <Input type="datetime-local" value={values.startsAt ? toLocalInput(values.startsAt) : ""} onChange={(event) => setValues({ ...values, startsAt: event.target.value ? fromLocalInput(event.target.value) : "" })} />
            </Field>
            <Field label="Disappears" hint="Optional. Empty means until you delete it." error={errors.endsAt}>
              <Input type="datetime-local" value={values.endsAt ? toLocalInput(values.endsAt) : ""} onChange={(event) => setValues({ ...values, endsAt: event.target.value ? fromLocalInput(event.target.value) : "" })} />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Add announcement"}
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

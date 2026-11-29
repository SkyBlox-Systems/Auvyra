"use client";

import { Button, Card, CardContent, cn, Input, Select, Textarea } from "@auvyra/ui";
import { Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteShowAction, saveShowAction } from "@/app/dashboard/radio-actions";
import type { FormResult } from "@/lib/forms";
import { DeleteButton } from "./form-parts";
import { Field } from "./ui";

export interface ShowExceptionValue {
  date: string;
  type: "cancelled" | "rescheduled";
  startTime: string | null;
  durationMinutes: number | null;
  note: string | null;
}

export interface ShowFormValues {
  id: string | null;
  name: string;
  description: string;
  artworkUrl: string;
  presenterIds: string[];
  timezone: string;
  startDate: string;
  startTime: string;
  durationMinutes: number;
  recurrence: { frequency: "none" | "weekly"; daysOfWeek: number[]; until: string | null };
  exceptions: ShowExceptionValue[];
  isSpecialEvent: boolean;
  status: "draft" | "active" | "archived";
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function ShowForm({
  initial,
  presenters,
  timezones,
}: {
  initial: ShowFormValues;
  presenters: { id: string; name: string }[];
  timezones: string[];
}) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const set = <Key extends keyof ShowFormValues>(key: Key, value: ShowFormValues[Key]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const setRecurrence = (patch: Partial<ShowFormValues["recurrence"]>) =>
    set("recurrence", { ...values.recurrence, ...patch });
  const updateException = (index: number, patch: Partial<ShowExceptionValue>) =>
    set("exceptions", values.exceptions.map((item, position) => (position === index ? { ...item, ...patch } : item)));

  function toggleDay(day: number) {
    const days = values.recurrence.daysOfWeek;
    setRecurrence({ daysOfWeek: days.includes(day) ? days.filter((item) => item !== day) : [...days, day].toSorted() });
  }

  function togglePresenter(id: string) {
    set("presenterIds", values.presenterIds.includes(id) ? values.presenterIds.filter((item) => item !== id) : [...values.presenterIds, id]);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const outcome = await saveShowAction(initial.id, values);
      setResult(outcome.ok ? { ok: true, message: "Show saved." } : outcome);
      if (outcome.ok && !initial.id) router.replace("/dashboard/schedule");
    });
  }

  return (
    <form onSubmit={submit} className="grid max-w-3xl gap-4">
      <Card>
        <CardContent className="grid gap-4">
          <Field label="Show name" error={errors.name}>
            <Input required maxLength={160} value={values.name} onChange={(event) => set("name", event.target.value)} />
          </Field>
          <Field label="Description" error={errors.description}>
            <Textarea maxLength={2000} value={values.description} onChange={(event) => set("description", event.target.value)} />
          </Field>
          <Field label="Artwork URL" error={errors.artworkUrl}>
            <Input type="url" placeholder="https://" value={values.artworkUrl} onChange={(event) => set("artworkUrl", event.target.value)} />
          </Field>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Presenters</legend>
            {presenters.length === 0 ? (
              <p className="text-sm text-muted">Add presenters first to assign them here.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {presenters.map((presenter) => (
                  <label
                    key={presenter.id}
                    className={cn(
                      "cursor-pointer rounded-full border px-3 py-1 text-sm transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring",
                      values.presenterIds.includes(presenter.id) ? "border-primary bg-primary/15 text-foreground" : "border-border-strong text-muted",
                    )}
                  >
                    <input type="checkbox" className="sr-only" checked={values.presenterIds.includes(presenter.id)} onChange={() => togglePresenter(presenter.id)} />
                    {presenter.name}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Date" hint={values.recurrence.frequency === "weekly" ? "First broadcast." : undefined} error={errors.startDate}>
              <Input required type="date" value={values.startDate} onChange={(event) => set("startDate", event.target.value)} />
            </Field>
            <Field label="Start time" error={errors.startTime}>
              <Input required type="time" value={values.startTime} onChange={(event) => set("startTime", event.target.value)} />
            </Field>
            <Field label="Length in minutes" error={errors.durationMinutes}>
              <Input required type="number" min={1} max={1440} value={values.durationMinutes} onChange={(event) => set("durationMinutes", Number(event.target.value))} />
            </Field>
          </div>
          <Field label="Time zone" error={errors.timezone}>
            <Select value={values.timezone} onChange={(event) => set("timezone", event.target.value)}>
              {timezones.map((zone) => (
                <option key={zone}>{zone}</option>
              ))}
            </Select>
          </Field>
          <Field label="Repeats">
            <Select
              value={values.recurrence.frequency}
              onChange={(event) => setRecurrence({ frequency: event.target.value as "none" | "weekly" })}
            >
              <option value="none">Does not repeat</option>
              <option value="weekly">Every week</option>
            </Select>
          </Field>
          {values.recurrence.frequency === "weekly" && (
            <>
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium">On these days</legend>
                <div className="flex flex-wrap gap-1.5">
                  {DAYS.map((day, index) => {
                    const value = index + 1;
                    const checked = values.recurrence.daysOfWeek.includes(value);
                    return (
                      <label
                        key={day}
                        className={cn(
                          "grid h-9 w-12 cursor-pointer place-items-center rounded-md border text-sm transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring",
                          checked ? "border-primary bg-primary/15 text-foreground" : "border-border-strong text-muted",
                        )}
                      >
                        <input type="checkbox" className="sr-only" checked={checked} onChange={() => toggleDay(value)} />
                        {day}
                      </label>
                    );
                  })}
                </div>
                {errors["recurrence.daysOfWeek"] && <p className="mt-1.5 text-sm text-danger">{errors["recurrence.daysOfWeek"]}</p>}
              </fieldset>
              <Field label="Ends on" hint="Optional." error={errors["recurrence.until"]} className="sm:max-w-56">
                <Input type="date" value={values.recurrence.until ?? ""} onChange={(event) => setRecurrence({ until: event.target.value || null })} />
              </Field>
            </>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={values.isSpecialEvent} onChange={(event) => set("isSpecialEvent", event.target.checked)} />
            Special event
          </label>
        </CardContent>
      </Card>

      {values.recurrence.frequency === "weekly" && (
        <Card>
          <CardContent className="grid gap-3">
            <div>
              <p className="text-sm font-medium">Exceptions</p>
              <p className="text-xs text-muted">Cancel or move a single broadcast without changing the rest.</p>
            </div>
            {values.exceptions.map((exception, index) => (
              <div key={index} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]">
                <Field label="Date">
                  <Input required type="date" value={exception.date} onChange={(event) => updateException(index, { date: event.target.value })} />
                </Field>
                <Field label="Change">
                  <Select
                    value={exception.type}
                    onChange={(event) => updateException(index, { type: event.target.value as ShowExceptionValue["type"] })}
                  >
                    <option value="cancelled">Cancelled</option>
                    <option value="rescheduled">Moved</option>
                  </Select>
                </Field>
                {exception.type === "rescheduled" ? (
                  <>
                    <Field label="New time">
                      <Input type="time" value={exception.startTime ?? ""} onChange={(event) => updateException(index, { startTime: event.target.value || null })} />
                    </Field>
                    <Field label="Minutes">
                      <Input
                        type="number"
                        min={1}
                        max={1440}
                        value={exception.durationMinutes ?? ""}
                        onChange={(event) => updateException(index, { durationMinutes: event.target.value ? Number(event.target.value) : null })}
                      />
                    </Field>
                  </>
                ) : (
                  <div className="hidden sm:col-span-2 sm:block" />
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove exception ${index + 1}`}
                  onClick={() => set("exceptions", values.exceptions.filter((_, position) => position !== index))}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
            ))}
            {errors.exceptions && <p className="text-sm text-danger">{errors.exceptions}</p>}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-fit"
              onClick={() => set("exceptions", [...values.exceptions, { date: values.startDate, type: "cancelled", startTime: null, durationMinutes: null, note: null }])}
            >
              <Plus aria-hidden="true" /> Add exception
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <Field label="Visibility" className="w-48">
          <Select value={values.status} onChange={(event) => set("status", event.target.value as ShowFormValues["status"])}>
            <option value="active">On the schedule</option>
            <option value="draft">Draft</option>
            <option value="archived">Archived</option>
          </Select>
        </Field>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save show"}
        </Button>
        {result?.message && (
          <p role="status" className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
            {result.message}
          </p>
        )}
      </div>

      {initial.id && (
        <DeleteButton
          label="Delete show"
          onDelete={async () => {
            const outcome = await deleteShowAction(initial.id!);
            if (outcome.ok) router.push("/dashboard/schedule");
            return outcome;
          }}
        />
      )}
    </form>
  );
}

"use client";

import { Button, Card, CardContent, Input, Textarea } from "@auvyra/ui";
import { Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { saveCompetitionAction, saveEventAction, savePollAction } from "@/app/dashboard/community-actions";
import { ImageField } from "@/components/builder/media-picker";
import { fromLocalInput, toLocalInput } from "@/lib/format";
import type { FormResult } from "@/lib/forms";
import type { CompetitionData, EventData, PollData } from "@/lib/services/community";
import { Field } from "./ui";

/** Shared by each form: tracks the values and goes back to the list after a first save. */
function useSave<Values>(initial: Values, id: string | null, listPath: string, submit: (values: Values) => Promise<FormResult>) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const patch = (fields: Partial<Values>) => setValues((current) => ({ ...current, ...fields }));
  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const outcome = await submit(values);
      setResult(outcome);
      if (!outcome.ok) return;
      if (id) router.refresh();
      else router.push(`${listPath}/${outcome.id}`);
    });
  };
  return { values, patch, errors, result, pending, onSubmit };
}

function Footer({ pending, result }: { pending: boolean; result: FormResult | null }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
      {result?.message && (
        <p role="status" className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
          {result.message}
        </p>
      )}
    </div>
  );
}

function FormCard({ onSubmit, children }: { onSubmit: (event: React.FormEvent) => void; children: ReactNode }) {
  return (
    <form onSubmit={onSubmit} className="max-w-2xl">
      <Card>
        <CardContent className="grid gap-4">{children}</CardContent>
      </Card>
    </form>
  );
}

function DateField({ label, value, onChange, error, hint, required = false }: { label: string; value: string | null; onChange: (iso: string) => void; error?: string; hint?: string; required?: boolean }) {
  return (
    <Field label={label} hint={hint} error={error}>
      <Input type="datetime-local" required={required} value={value ? toLocalInput(value) : ""} onChange={(event) => onChange(fromLocalInput(event.target.value))} />
    </Field>
  );
}

const newOptionId = () => Math.random().toString(36).slice(2, 10);

export function PollForm({ id, initial }: { id: string | null; initial: PollData }) {
  const form = useSave(initial, id, "/dashboard/polls", (values) => savePollAction(id, values));
  const { values, patch, errors } = form;
  const setOption = (index: number, label: string) => patch({ options: values.options.map((option, position) => (position === index ? { ...option, label } : option)) });

  return (
    <FormCard onSubmit={form.onSubmit}>
      <Field label="Question" error={errors.question}>
        <Input required maxLength={200} value={values.question} onChange={(event) => patch({ question: event.target.value })} />
      </Field>
      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-sm font-medium">Options</legend>
        {values.options.map((option, index) => (
          <div key={option.id} className="flex gap-1">
            <Input aria-label={`Option ${index + 1}`} required maxLength={120} value={option.label} onChange={(event) => setOption(index, event.target.value)} />
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove option ${index + 1}`} disabled={values.options.length <= 2} onClick={() => patch({ options: values.options.filter((_, position) => position !== index) })}>
              <X aria-hidden="true" />
            </Button>
          </div>
        ))}
        {errors.options && <p className="text-sm text-danger">{errors.options}</p>}
        <Button type="button" variant="secondary" size="sm" className="w-fit" disabled={values.options.length >= 10} onClick={() => patch({ options: [...values.options, { id: newOptionId(), label: "" }] })}>
          <Plus aria-hidden="true" /> Add option
        </Button>
      </fieldset>
      <DateField label="Closes" hint="Optional. Leave empty to close it by hand." value={values.closesAt} error={errors.closesAt} onChange={(closesAt) => patch({ closesAt })} />
      <Footer pending={form.pending} result={form.result} />
    </FormCard>
  );
}

export function CompetitionForm({ id, initial }: { id: string | null; initial: CompetitionData }) {
  const form = useSave(initial, id, "/dashboard/competitions", (values) => saveCompetitionAction(id, values));
  const { values, patch, errors } = form;

  return (
    <FormCard onSubmit={form.onSubmit}>
      <Field label="Title" error={errors.title}>
        <Input required maxLength={160} value={values.title} onChange={(event) => patch({ title: event.target.value })} />
      </Field>
      <Field label="Prize" error={errors.prize}>
        <Input maxLength={200} value={values.prize} onChange={(event) => patch({ prize: event.target.value })} />
      </Field>
      <Field label="Short summary" error={errors.summary}>
        <Input maxLength={300} value={values.summary} onChange={(event) => patch({ summary: event.target.value })} />
      </Field>
      <Field label="Details" error={errors.description}>
        <Textarea rows={5} maxLength={4000} value={values.description} onChange={(event) => patch({ description: event.target.value })} />
      </Field>
      <Field label="Question for entrants" hint="Optional. Leave empty to take entries with just a name and email." error={errors.question}>
        <Input maxLength={200} value={values.question} onChange={(event) => patch({ question: event.target.value })} />
      </Field>
      <ImageField label="Image" error={errors.imageUrl} value={values.imageUrl} onChange={(imageUrl) => patch({ imageUrl })} />
      <DateField label="Closes" hint="Optional. Leave empty to close it by hand." value={values.closesAt} error={errors.closesAt} onChange={(closesAt) => patch({ closesAt })} />
      <Field label="Rules" error={errors.rules}>
        <Textarea rows={5} maxLength={4000} value={values.rules} onChange={(event) => patch({ rules: event.target.value })} />
      </Field>
      <Footer pending={form.pending} result={form.result} />
    </FormCard>
  );
}

export function EventForm({ id, initial }: { id: string | null; initial: EventData }) {
  const form = useSave(initial, id, "/dashboard/events", (values) => saveEventAction(id, values));
  const { values, patch, errors } = form;

  return (
    <FormCard onSubmit={form.onSubmit}>
      <Field label="Title" error={errors.title}>
        <Input required maxLength={160} value={values.title} onChange={(event) => patch({ title: event.target.value })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <DateField required label="Starts" value={values.startsAt} error={errors.startsAt} onChange={(startsAt) => patch({ startsAt })} />
        <DateField label="Ends" hint="Optional." value={values.endsAt} error={errors.endsAt} onChange={(endsAt) => patch({ endsAt })} />
      </div>
      <Field label="Location" error={errors.location}>
        <Input maxLength={200} value={values.location} onChange={(event) => patch({ location: event.target.value })} />
      </Field>
      <Field label="Short summary" error={errors.summary}>
        <Input maxLength={300} value={values.summary} onChange={(event) => patch({ summary: event.target.value })} />
      </Field>
      <Field label="Details" error={errors.description}>
        <Textarea rows={5} maxLength={4000} value={values.description} onChange={(event) => patch({ description: event.target.value })} />
      </Field>
      <ImageField label="Image" error={errors.imageUrl} value={values.imageUrl} onChange={(imageUrl) => patch({ imageUrl })} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ticket link" hint="Optional." error={errors.ticketUrl}>
          <Input placeholder="https://" value={values.ticketUrl} onChange={(event) => patch({ ticketUrl: event.target.value })} />
        </Field>
        <Field label="Ticket button label" error={errors.ticketLabel}>
          <Input maxLength={40} placeholder="Get tickets" value={values.ticketLabel} onChange={(event) => patch({ ticketLabel: event.target.value })} />
        </Field>
      </div>
      <Footer pending={form.pending} result={form.result} />
    </FormCard>
  );
}

"use client";

import { Button, Input, Select, Textarea } from "@auvyra/ui";
import { CircleCheck } from "lucide-react";
import { useState, useTransition } from "react";
import { sendApplication } from "@/app/(station)/apply/actions";
import { Field } from "@/components/dashboard/ui";
import type { FormResult } from "@/lib/forms";
import { useT } from "@/components/station/i18n";

export function ApplyForm({
  positions,
  questions,
}: {
  positions: { value: string; label: string }[];
  questions: { label: string; required: boolean }[];
}) {
  const t = useT();
  const [values, setValues] = useState({ position: positions[0]?.value ?? "", name: "", email: "", website: "" });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};

  if (result?.ok) {
    return (
      <p role="status" className="flex items-center gap-2 text-success">
        <CircleCheck className="size-5" aria-hidden="true" /> Thanks for applying. The team will be in touch.
      </p>
    );
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => setResult(await sendApplication({ ...values, answers })));
      }}
    >
      <Field label={t("Position")} error={errors.position}>
        <Select value={values.position} onChange={(event) => setValues({ ...values, position: event.target.value })}>
          {positions.map((position) => (
            <option key={position.value} value={position.value}>
              {position.label}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Your name")} error={errors.name}>
          <Input required autoComplete="name" maxLength={120} value={values.name} onChange={(event) => setValues({ ...values, name: event.target.value })} />
        </Field>
        <Field label={t("Email")} error={errors.email}>
          <Input required type="email" autoComplete="email" value={values.email} onChange={(event) => setValues({ ...values, email: event.target.value })} />
        </Field>
      </div>
      {questions.map((question) => (
        <Field key={question.label} label={question.label} hint={question.required ? undefined : t("Optional.")} error={errors[`answers.${question.label}`]}>
          <Textarea required={question.required} rows={4} maxLength={10_000} value={answers[question.label] ?? ""} onChange={(event) => setAnswers({ ...answers, [question.label]: event.target.value })} />
        </Field>
      ))}
      {/* A trap for bots. People never see or reach it. */}
      <div aria-hidden="true" className="absolute -left-[9999px]">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" value={values.website} onChange={(event) => setValues({ ...values, website: event.target.value })} />
        </label>
      </div>
      {result && !result.ok && result.message && (
        <p role="alert" className="text-sm text-danger">
          {result.message}
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-fit">
        {pending ? t("Sending…") : t("Send application")}
      </Button>
    </form>
  );
}

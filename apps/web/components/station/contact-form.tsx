"use client";

import { Button, Input, Textarea } from "@auvyra/ui";
import { CircleCheck } from "lucide-react";
import { useState, useTransition } from "react";
import { sendContactMessage } from "@/app/(station)/contact/actions";
import { Field } from "@/components/dashboard/ui";
import type { FormResult } from "@/lib/forms";
import { useT } from "@/components/station/i18n";

export function ContactForm() {
  const t = useT();
  const [values, setValues] = useState({ name: "", email: "", subject: "", message: "", website: "" });
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const set = (key: keyof typeof values, value: string) => setValues((current) => ({ ...current, [key]: value }));

  if (result?.ok) {
    return (
      <p role="status" className="flex items-center gap-2 text-success">
        <CircleCheck className="size-5 shrink-0" aria-hidden="true" /> Thanks. Your message is on its way to the team.
      </p>
    );
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => setResult(await sendContactMessage(values)));
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Your name")} error={errors.name}>
          <Input required name="name" autoComplete="name" maxLength={120} value={values.name} onChange={(event) => set("name", event.target.value)} />
        </Field>
        <Field label={t("Email")} error={errors.email}>
          <Input required name="email" type="email" autoComplete="email" value={values.email} onChange={(event) => set("email", event.target.value)} />
        </Field>
      </div>
      <Field label={t("Subject")} hint={t("Optional.")} error={errors.subject}>
        <Input name="subject" maxLength={160} value={values.subject} onChange={(event) => set("subject", event.target.value)} />
      </Field>
      <Field label={t("Message")} error={errors.message}>
        <Textarea required name="message" rows={6} maxLength={5000} value={values.message} onChange={(event) => set("message", event.target.value)} />
      </Field>
      {/* A trap for bots. People never see or reach it. */}
      <div aria-hidden="true" className="absolute -left-[9999px]">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" value={values.website} onChange={(event) => set("website", event.target.value)} />
        </label>
      </div>
      {result && !result.ok && result.message && (
        <p role="alert" className="text-sm text-danger">
          {result.message}
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-fit">
        {pending ? t("Sending…") : t("Send message")}
      </Button>
    </form>
  );
}

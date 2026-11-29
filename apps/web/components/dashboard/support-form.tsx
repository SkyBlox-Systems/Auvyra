"use client";

import { Button, Card, CardContent, CardHeader, CardTitle, Input, Textarea } from "@auvyra/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { prepareSupportReportAction, sendSupportReportAction } from "@/app/dashboard/support-actions";
import type { SupportPreview, SupportResult } from "@/lib/services/support";
import { DEBUG_ACCESS_DAYS } from "@/lib/support-debug-days";
import { Field } from "./ui";

/**
 * Get help, in two steps: say what's wrong and who you are, then look over the report and send it.
 * What's sent is exactly what's shown, minus anything unticked.
 */
export function SupportForm({ defaultName, defaultEmail, askTester = true }: { defaultName: string; defaultEmail: string; askTester?: boolean }) {
  const router = useRouter();
  const [values, setValues] = useState({ message: "", contactName: defaultName, contactEmail: defaultEmail, testerEmail: askTester ? defaultEmail : "", inviteCode: "", allowDebug: true });
  const [preview, setPreview] = useState<SupportPreview | null>(null);
  const [left, setLeft] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<SupportResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const set = (patch: Partial<typeof values>) => setValues((current) => ({ ...current, ...patch }));
  const toggle = (key: string, keep: boolean) =>
    setLeft((current) => {
      const next = new Set(current);
      if (keep) next.delete(key);
      else next.add(key);
      return next;
    });

  if (result?.ok && result.reference) {
    return (
      <Card>
        <CardContent className="grid gap-3">
          <p role="status" className="text-lg font-semibold">
            Sent. Your reference is <span className="font-mono select-all">{result.reference}</span>
          </p>
          <p className="text-sm text-muted">
            {result.conversation
              ? `The Auvyra team will reply in the conversation above, and email ${values.contactEmail} when they do. You can add to it there too.`
              : `The Auvyra team will reply to ${values.contactEmail}. We've emailed you the reference too, so quote it if you write to us about this.`}
          </p>
          {values.allowDebug && <p className="text-sm text-muted">They can open this station&apos;s debug page for {DEBUG_ACCESS_DAYS} days. You can end that above this form.</p>}
        </CardContent>
      </Card>
    );
  }

  function prepare(event: React.FormEvent) {
    event.preventDefault();
    setResult(null);
    startTransition(async () => {
      setPreview(await prepareSupportReportAction());
      setLeft(new Set());
    });
  }

  function send() {
    if (!preview) return;
    startTransition(async () => {
      const outcome = await sendSupportReportAction({
        ...values,
        sections: preview.sections.filter((section) => !left.has(section.title)),
        errors: left.has("errors") ? [] : preview.errors,
      });
      setResult(outcome);
      // The new conversation appears above the form.
      if (outcome.ok && outcome.conversation) router.refresh();
    });
  }

  return (
    <div className="grid gap-4">
      <form onSubmit={prepare}>
        <Card>
          <CardContent className="grid gap-4">
            <Field label="What's wrong?" hint="What you did, what happened, and what you expected instead." error={errors.message}>
              <Textarea required rows={6} maxLength={5000} value={values.message} onChange={(event) => set({ message: event.target.value })} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Your name" error={errors.contactName}>
                <Input required maxLength={100} autoComplete="name" value={values.contactName} onChange={(event) => set({ contactName: event.target.value })} />
              </Field>
              <Field label="Reply to" hint="Where the Auvyra team should answer." error={errors.contactEmail}>
                <Input required type="email" autoComplete="email" value={values.contactEmail} onChange={(event) => set({ contactEmail: event.target.value })} />
              </Field>
            </div>
            {askTester && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Testing email" hint="The email you signed up to test Auvyra with. Not needed once Auvyra is out." error={errors.testerEmail}>
                  <Input type="email" value={values.testerEmail} onChange={(event) => set({ testerEmail: event.target.value })} />
                </Field>
                <Field label="Invite code" hint="From your private testing email. Public testers can leave it empty." error={errors.inviteCode}>
                  <Input autoComplete="off" maxLength={20} placeholder="ABCD-2345" value={values.inviteCode} onChange={(event) => set({ inviteCode: event.target.value })} />
                </Field>
              </div>
            )}
            <div>
              <Button type="submit" variant={preview ? "secondary" : "default"} disabled={pending}>
                {pending && !preview ? "Putting the report together…" : preview ? "Check again" : "Next: see the report"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </form>

      {preview && (
        <section aria-labelledby="report-heading" className="grid gap-4">
          <div>
            <h2 id="report-heading" className="text-lg font-semibold">
              What will be sent
            </h2>
            <p className="mt-1 text-sm text-muted">
              Along with what you wrote above, your station&apos;s name, {preview.station.url} and Auvyra {preview.station.auvyraVersion}. Untick anything
              you&apos;d rather keep. Passwords, keys and listeners&apos; details are never included.
            </p>
          </div>

          {preview.sections.map((section) => {
            const kept = !left.has(section.title);
            return (
              <Card key={section.title} className={kept ? undefined : "opacity-60"}>
                <CardHeader className="flex flex-row items-center justify-between gap-3">
                  <CardTitle>{section.title}</CardTitle>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" aria-label={`Include ${section.title}`} className="size-4 accent-primary" checked={kept} onChange={(event) => toggle(section.title, event.target.checked)} />
                    Include
                  </label>
                </CardHeader>
                <CardContent>
                  <dl className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
                    {section.items.map((item) => (
                      <div key={item.label} className="contents">
                        <dt className="text-muted">{item.label}</dt>
                        <dd className="wrap-anywhere">{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                </CardContent>
              </Card>
            );
          })}

          <Card className={left.has("errors") ? "opacity-60" : undefined}>
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <CardTitle>Recent errors</CardTitle>
              {preview.errors.length > 0 && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" aria-label="Include recent errors" className="size-4 accent-primary" checked={!left.has("errors")} onChange={(event) => toggle("errors", event.target.checked)} />
                  Include
                </label>
              )}
            </CardHeader>
            <CardContent>
              {preview.errors.length === 0 ? (
                <p className="text-sm text-muted">No server errors since Auvyra last started.</p>
              ) : (
                <ol aria-label="Recent errors" className="grid gap-2">
                  {preview.errors.map((error, index) => (
                    <li key={index} className="rounded-md border border-border p-3 text-sm">
                      <p className="text-xs text-muted">
                        {error.at} · {error.where}
                      </p>
                      <p className="mt-1 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{error.message}</p>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent>
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={values.allowDebug} onChange={(event) => set({ allowDebug: event.target.checked })} />
                <span>
                  <span className="block font-medium">Let the Auvyra team open a debug page on this station for {DEBUG_ACCESS_DAYS} days</span>
                  <span className="block text-muted">
                    A read-only page with the same details, kept up to date, plus your recent activity history. It opens with a code sent in this
                    report, and every visit shows in your activity history. You can end it here at any time.
                  </span>
                </span>
              </label>
            </CardContent>
          </Card>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" disabled={pending} onClick={send}>
              {pending ? "Sending…" : "Send to the Auvyra team"}
            </Button>
            <p className="text-sm text-muted">Nothing has been sent yet.</p>
          </div>
        </section>
      )}

      {result && !result.ok && result.message && (
        <p role="status" className="text-sm text-danger">
          {result.message}
        </p>
      )}
    </div>
  );
}

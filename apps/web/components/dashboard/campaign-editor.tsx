"use client";

import { Button, Card, CardContent, Input } from "@auvyra/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveCampaignAction, sendCampaignAction, sendCampaignTestAction } from "@/app/dashboard/email-actions";
import type { FormResult } from "@/lib/forms";
import { RichTextEditor } from "./rich-text-editor";
import { Field } from "./ui";

export function CampaignEditor({ id, initial, subscribers, emailReady }: { id: string | null; initial: { subject: string; html: string }; subscribers: number; emailReady: boolean }) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [result, setResult] = useState<FormResult | null>(null);
  const [armed, setArmed] = useState(false);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};

  /** A draft is always saved first, so what gets sent is what is on screen. */
  const save = async () => {
    const saved = await saveCampaignAction(id, values);
    if (!saved.ok) setResult(saved);
    return saved.ok ? (saved.id ?? id) : null;
  };

  return (
    <form
      className="max-w-3xl"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const saved = await save();
          if (!saved) return;
          setResult({ ok: true, message: "Saved." });
          if (!id) router.push(`/dashboard/newsletter/${saved}`);
        });
      }}
    >
      <Card>
        <CardContent className="grid gap-4">
          <Field label="Subject" error={errors.subject}>
            <Input required maxLength={200} value={values.subject} onChange={(event) => setValues({ ...values, subject: event.target.value })} />
          </Field>
          <RichTextEditor label="Your message" value={values.html} onChange={(html) => setValues((current) => ({ ...current, html }))} />
          {!emailReady && <p className="text-sm text-warning">Set up email under Integrations before you can send this.</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="secondary" disabled={pending}>
              {pending ? "Saving…" : "Save draft"}
            </Button>
            {id && (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pending || !emailReady}
                  onClick={() =>
                    startTransition(async () => {
                      if (await save()) setResult(await sendCampaignTestAction(id));
                    })
                  }
                >
                  Send a test to me
                </Button>
                <Button
                  type="button"
                  variant={armed ? "destructive" : "default"}
                  disabled={pending || !emailReady || subscribers === 0}
                  onClick={() => {
                    if (!armed) return setArmed(true);
                    startTransition(async () => {
                      if (!(await save())) return;
                      const outcome = await sendCampaignAction(id);
                      setResult(outcome);
                      setArmed(false);
                      if (outcome.ok) router.push("/dashboard/newsletter");
                    });
                  }}
                >
                  {armed ? `Yes, email ${subscribers} ${subscribers === 1 ? "person" : "people"}` : "Send to subscribers"}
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

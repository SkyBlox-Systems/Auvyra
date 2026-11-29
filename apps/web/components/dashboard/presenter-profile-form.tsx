"use client";

import { Button, Card, CardContent, Textarea } from "@auvyra/ui";
import { useState, useTransition } from "react";
import { saveMyPresenterProfileAction } from "@/app/dashboard/radio-actions";
import type { FormResult } from "@/lib/forms";
import { SocialLinksEditor, type SocialLinkValue } from "./form-parts";
import { PhotoField } from "./photo-field";
import { Field } from "./ui";

export interface PresenterProfileValues {
  photoUrl: string;
  bio: string;
  socialLinks: SocialLinkValue[];
}

export function PresenterProfileForm({ initial }: { initial: PresenterProfileValues }) {
  const [values, setValues] = useState(initial);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};

  function submit(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const outcome = await saveMyPresenterProfileAction(values);
      setResult(outcome.ok ? { ok: true, message: "Profile saved." } : outcome);
    });
  }

  return (
    <form onSubmit={submit} className="max-w-2xl">
      <Card>
        <CardContent className="grid gap-4">
          <PhotoField whose="mine" value={values.photoUrl} error={errors.photoUrl} onChange={(photoUrl) => setValues({ ...values, photoUrl })} />
          <Field label="Biography" error={errors.bio}>
            <Textarea rows={6} maxLength={10_000} value={values.bio} onChange={(event) => setValues({ ...values, bio: event.target.value })} />
          </Field>
          <div>
            <p className="mb-1.5 text-sm font-medium">Social links</p>
            <SocialLinksEditor value={values.socialLinks} onChange={(socialLinks) => setValues({ ...values, socialLinks })} />
            {Object.keys(errors).some((key) => key.startsWith("socialLinks")) && <p className="mt-1.5 text-sm text-danger">Each link needs a full address starting with https://</p>}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save profile"}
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

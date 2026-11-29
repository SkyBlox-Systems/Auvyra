"use client";

import { Button, Card, CardContent, Input, Select, Textarea } from "@auvyra/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deletePresenterAction, savePresenterAction } from "@/app/dashboard/radio-actions";
import type { FormResult } from "@/lib/forms";
import { DeleteButton, SocialLinksEditor, type SocialLinkValue } from "./form-parts";
import { PhotoField } from "./photo-field";
import { Field } from "./ui";

export interface PresenterFormValues {
  id: string | null;
  name: string;
  photoUrl: string;
  bio: string;
  socialLinks: SocialLinkValue[];
  status: "active" | "hiatus" | "inactive";
  userId: string;
  /** Separated by commas. */
  djNames: string;
}

export function PresenterForm({ initial, accounts }: { initial: PresenterFormValues; accounts: { id: string; name: string }[] }) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const set = <Key extends keyof PresenterFormValues>(key: Key, value: PresenterFormValues[Key]) =>
    setValues((current) => ({ ...current, [key]: value }));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const outcome = await savePresenterAction(initial.id, values);
      setResult(outcome.ok ? { ok: true, message: "Presenter saved." } : outcome);
      if (outcome.ok && !initial.id) router.replace("/dashboard/presenters");
    });
  }

  return (
    <form onSubmit={submit} className="grid max-w-2xl gap-4">
      <Card>
        <CardContent className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" error={errors.name}>
              <Input required maxLength={120} value={values.name} onChange={(event) => set("name", event.target.value)} />
            </Field>
            <Field label="Status" error={errors.status}>
              <Select value={values.status} onChange={(event) => set("status", event.target.value as PresenterFormValues["status"])}>
                <option value="active">Active</option>
                <option value="hiatus">On hiatus</option>
                <option value="inactive">Inactive</option>
              </Select>
            </Field>
          </div>
          <Field label="Login account" hint="Gives this person their presenter dashboard, and lets them edit this profile." error={errors.userId}>
            <Select value={values.userId} onChange={(event) => set("userId", event.target.value)}>
              <option value="">Not linked</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
          </Field>
          <PhotoField whose="any" value={values.photoUrl} error={errors.photoUrl} onChange={(photoUrl) => set("photoUrl", photoUrl)} />
          <Field
            label="Goes live in AzuraCast as"
            hint="The DJ account names this person broadcasts with in AzuraCast, separated by commas. While one of them is live, your website shows this presenter's name and photo. Accounts made by the Auvyra Live app are matched by themselves."
            error={errors.djNames}
          >
            <Input maxLength={400} placeholder="e.g. djana" autoComplete="off" spellCheck={false} value={values.djNames} onChange={(event) => set("djNames", event.target.value)} />
          </Field>
          <Field label="Biography" error={errors.bio}>
            <Textarea rows={6} maxLength={10_000} value={values.bio} onChange={(event) => set("bio", event.target.value)} />
          </Field>
          <div>
            <p className="mb-1.5 text-sm font-medium">Social links</p>
            <SocialLinksEditor value={values.socialLinks} onChange={(links) => set("socialLinks", links)} />
            {Object.entries(errors).some(([key]) => key.startsWith("socialLinks")) && (
              <p className="mt-1.5 text-sm text-danger">Each link needs a full address starting with https://</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save presenter"}
            </Button>
            {result?.message && (
              <p role="status" className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
                {result.message}
              </p>
            )}
          </div>
        </CardContent>
      </Card>
      {initial.id && (
        <DeleteButton
          label="Delete presenter"
          onDelete={async () => {
            const outcome = await deletePresenterAction(initial.id!);
            if (outcome.ok) router.push("/dashboard/presenters");
            return outcome;
          }}
        />
      )}
    </form>
  );
}

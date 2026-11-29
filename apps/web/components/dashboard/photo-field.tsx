"use client";

import { Button, Input } from "@auvyra/ui";
import { Mic2, Upload, X } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { uploadPresenterPhotoAction } from "@/app/dashboard/radio-actions";
import { Field } from "./ui";

/**
 * A presenter's picture: uploaded from the computer or phone, or a web address. Shown round, as on
 * the website, so it's clear how it will be cropped.
 */
export function PhotoField({ value, onChange, whose, error }: { value: string; onChange: (url: string) => void; whose: "mine" | "any"; error?: string }) {
  const file = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const upload = (chosen: File) => {
    setProblem(null);
    const form = new FormData();
    form.set("file", chosen);
    startTransition(async () => {
      const outcome = await uploadPresenterPhotoAction(whose, form);
      // Stored as a full address: the picture is also used by the app and Discord, away from the site.
      if (outcome.ok && outcome.id) onChange(`${window.location.origin}/media/${outcome.id}`);
      else setProblem(outcome.message ?? "That picture couldn't be uploaded.");
    });
  };

  return (
    <div className="grid gap-2">
      <p className="text-sm font-medium">Photo</p>
      <div className="flex flex-wrap items-center gap-4">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="The current photo" className="size-20 shrink-0 rounded-full bg-elevated object-cover ring-2 ring-primary/60 ring-offset-2 ring-offset-background" />
        ) : (
          <span className="grid size-20 shrink-0 place-items-center rounded-full bg-elevated text-muted" aria-hidden="true">
            <Mic2 className="size-7" />
          </span>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              event.target.value = "";
              if (chosen) upload(chosen);
            }}
          />
          <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => file.current?.click()}>
            <Upload aria-hidden="true" /> {pending ? "Uploading…" : value ? "Upload a new picture" : "Upload a picture"}
          </Button>
          {value && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")}>
              <X aria-hidden="true" /> Remove
            </Button>
          )}
        </div>
      </div>
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
      <p className="text-xs text-muted">A square picture works best. PNG, JPEG, GIF or WebP, up to 10 MB. It shows on the presenter page, and on the website while {whose === "mine" ? "you're" : "they're"} live.</p>
      <Field label="Or a web address" error={error}>
        <Input type="url" placeholder="https://" value={value} onChange={(event) => onChange(event.target.value)} />
      </Field>
    </div>
  );
}

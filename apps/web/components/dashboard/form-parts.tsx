"use client";

import { Button, Input, Select } from "@auvyra/ui";
import { Plus, X } from "lucide-react";
import { useState, useTransition } from "react";
import type { FormResult } from "@/lib/forms";

/** A two-step delete, so a stray click cannot destroy anything. */
export function DeleteButton({ label, onDelete }: { label: string; onDelete: () => Promise<FormResult> }) {
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function confirm() {
    startTransition(async () => {
      const result = await onDelete();
      if (!result.ok) {
        setError(result.message ?? "Could not delete this.");
        setArmed(false);
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {armed ? (
        <>
          <span className="text-sm text-muted">Delete this permanently?</span>
          <Button type="button" variant="destructive" size="sm" onClick={confirm} disabled={pending}>
            {pending ? "Deleting…" : "Yes, delete"}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setArmed(false)} disabled={pending}>
            Keep it
          </Button>
        </>
      ) : (
        <Button type="button" variant="destructive" size="sm" onClick={() => setArmed(true)}>
          {label}
        </Button>
      )}
      {error && (
        <p role="alert" className="w-full text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export interface SocialLinkValue {
  platform: string;
  url: string;
}

const PLATFORMS = ["Website", "Instagram", "X", "Facebook", "TikTok", "YouTube", "SoundCloud", "Mixcloud", "Twitch", "Discord"];

export function SocialLinksEditor({ value, onChange }: { value: SocialLinkValue[]; onChange: (links: SocialLinkValue[]) => void }) {
  const update = (index: number, patch: Partial<SocialLinkValue>) =>
    onChange(value.map((link, position) => (position === index ? { ...link, ...patch } : link)));

  return (
    <div className="grid gap-2">
      {value.map((link, index) => (
        <div key={index} className="grid grid-cols-[8rem_minmax(0,1fr)_auto] gap-2">
          <Select
            aria-label={`Link ${index + 1} platform`}
            value={link.platform}
            onChange={(event) => update(index, { platform: event.target.value })}
          >
            {Array.from(new Set([...PLATFORMS, link.platform])).map((platform) => (
              <option key={platform}>{platform}</option>
            ))}
          </Select>
          <Input
            aria-label={`Link ${index + 1} URL`}
            type="url"
            placeholder="https://"
            value={link.url}
            onChange={(event) => update(index, { url: event.target.value })}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove link ${index + 1}`}
            onClick={() => onChange(value.filter((_, position) => position !== index))}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="w-fit"
        onClick={() => onChange([...value, { platform: PLATFORMS[0]!, url: "" }])}
      >
        <Plus aria-hidden="true" /> Add link
      </Button>
    </div>
  );
}

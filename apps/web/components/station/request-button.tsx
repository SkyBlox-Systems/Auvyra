"use client";

import { Button } from "@auvyra/ui";
import { Check, Disc3 } from "lucide-react";
import { useState, useTransition } from "react";
import { requestSongAction } from "@/app/(station)/listener-actions";
import type { RequestableTrack } from "@/lib/listener-features";
import { useT } from "./i18n";

/** One song. The outcome sits under the title, so a refusal never squeezes it. */
export function RequestRow({ song, shoutouts }: { song: RequestableTrack; shoutouts: boolean }) {
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const t = useT();

  return (
    <li className="flex items-center gap-3 overflow-hidden site-card rounded-lg border border-border bg-surface pr-3">
      {song.art ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={song.art} alt="" loading="lazy" className="size-16 shrink-0 self-stretch object-cover" />
      ) : (
        <span className="grid size-16 shrink-0 place-items-center self-stretch bg-elevated text-muted">
          <Disc3 className="size-5" aria-hidden="true" />
        </span>
      )}
      <span className="min-w-0 flex-1 py-2">
        <span className="block truncate font-medium">{song.title}</span>
        <span className="block truncate text-sm text-muted">{song.artist}</span>
        {result && (
          <span role={result.ok ? "status" : "alert"} className={result.ok ? "mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-success" : "mt-0.5 block text-xs text-danger"}>
            {result.ok && <Check className="size-3.5" aria-hidden="true" />}
            {result.message}
            {result.ok && shoutouts && (
              <a href="#shoutout" className="text-secondary underline underline-offset-2">
                {t("Add a shoutout")}
              </a>
            )}
          </span>
        )}
      </span>
      {!result?.ok && (
        <Button type="button" variant="secondary" size="sm" className="shrink-0" disabled={pending} aria-label={t("Request {title}", { title: song.title })} onClick={() => startTransition(async () => setResult(await requestSongAction(song.requestId)))}>
          {pending ? t("Sending…") : t("Request")}
        </Button>
      )}
    </li>
  );
}

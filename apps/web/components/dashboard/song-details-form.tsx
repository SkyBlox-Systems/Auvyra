"use client";

import { Button, Card, CardContent, Input } from "@auvyra/ui";
import { useState, useTransition } from "react";
import { measureLyricsTimingAction, saveLyricsOffsetAction, saveSongDetailsAction } from "@/app/dashboard/song-details-actions";
import type { FormResult } from "@/lib/forms";
import type { LyricsTiming } from "@/lib/services/lyrics-timing";
import { Field } from "./ui";

export interface SongDetailsFormProps {
  enabled: boolean;
  lyrics: boolean;
  spotify: { enabled: boolean; clientId: string; hasSecret: boolean };
}

export function SongDetailsForm({ enabled, lyrics, spotify }: SongDetailsFormProps) {
  const [values, setValues] = useState({ enabled, lyrics, spotify: spotify.enabled, spotifyClientId: spotify.clientId, spotifyClientSecret: "" });
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const set = (patch: Partial<typeof values>) => setValues((current) => ({ ...current, ...patch }));

  return (
    <form
      className="mt-4"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const outcome = await saveSongDetailsAction(values);
          setResult(outcome);
          if (outcome.ok) set({ spotifyClientSecret: "" });
        });
      }}
    >
      <Card>
        <CardContent className="grid gap-4">
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={values.enabled} onChange={(event) => set({ enabled: event.target.checked })} />
            <span>
              <span className="block font-medium">Look up song details</span>
              <span className="block text-muted">
                Tidies how song and artist names are written, fills in the album, and adds album art for songs AzuraCast has none for. Your
                player, the app and listeners&apos; Discord profiles show it. Each song&apos;s artist and title are sent to MusicBrainz, a free,
                open music database, and to Spotify if you set it up below.
              </span>
            </span>
          </label>

          <fieldset className="grid gap-3 rounded-md border border-border p-3 text-sm" disabled={!values.enabled}>
            <legend className="px-1 font-medium">Spotify (optional)</legend>
            <label className="flex items-start gap-3">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={values.spotify} onChange={(event) => set({ spotify: event.target.checked })} />
              <span>
                <span className="block font-medium">Look songs up on Spotify first</span>
                <span className="block text-muted">Spotify&apos;s album art and names, and a link to the exact track. Songs Spotify doesn&apos;t have still come from MusicBrainz.</span>
              </span>
            </label>
            <p className="rounded-md bg-warning/10 p-3 text-warning">
              Spotify&apos;s developer rules may not allow this for a radio station, and Spotify can switch your app off at any time; songs then
              come from MusicBrainz again. You agree to Spotify&apos;s terms when you create the app, so it&apos;s your decision. The app&apos;s owner
              needs Spotify Premium.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Client ID" hint="From your app in the Spotify Developer Dashboard." error={errors.spotifyClientId}>
                <Input autoComplete="off" spellCheck={false} value={values.spotifyClientId} onChange={(event) => set({ spotifyClientId: event.target.value })} />
              </Field>
              <Field label="Client secret" hint={spotify.hasSecret ? "Saved and encrypted. Leave empty to keep it." : "Shown under the Client ID, after View client secret."} error={errors.spotifyClientSecret}>
                <Input type="password" autoComplete="off" value={values.spotifyClientSecret} onChange={(event) => set({ spotifyClientSecret: event.target.value })} />
              </Field>
            </div>
          </fieldset>

          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={values.lyrics} onChange={(event) => set({ lyrics: event.target.checked })} />
            <span>
              <span className="block font-medium">Look up lyrics</span>
              <span className="block text-muted">
                For songs AzuraCast has no lyrics for, finds them on LRCLIB, a free, open lyrics database, and shows them under the song on your
                site, following along as it plays. Only your server asks, about the song on air. Lyrics are protected by copyright: check you are allowed to show them where
                you broadcast. Turn them off for listeners under Site Builder, Features.
              </span>
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save song details"}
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

/**
 * When the words appear. AzuraCast notes each song's start a few seconds late, so timed lyrics are
 * moved to match what listeners hear; the station can measure it against its own stream.
 */
export function LyricsTimingForm({ timing }: { timing: LyricsTiming }) {
  const [offset, setOffset] = useState(String(timing.offset));
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const error = result && !result.ok ? result.fields?.offset : undefined;
  const measured = timing.measuredAt ? new Date(timing.measuredAt).toLocaleString() : null;

  return (
    <form
      className="mt-4"
      // The station checks the number and says what's wrong in words, as the other forms do.
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => setResult(await saveLyricsOffsetAction({ offset })));
      }}
    >
      <Card>
        <CardContent className="grid gap-4 text-sm">
          <div>
            <h3 className="font-medium">Lyrics timing</h3>
            <p className="text-muted">
              Timed lyrics follow the song as it plays. AzuraCast notes when each song started a few seconds after it really began, so the words
              are moved to match what listeners hear. Negative shows them earlier. Listeners can still nudge it for their own player.
            </p>
          </div>
          <Field
            label="Move the words by (seconds)"
            hint={timing.measuring ? "Measuring now. Reload this page after the next song starts." : measured ? `Measured on your stream on ${measured}.` : "Not measured yet: this is a typical value."}
            error={error}
          >
            <Input type="number" step="0.1" min="-15" max="15" inputMode="decimal" className="max-w-32" value={offset} onChange={(event) => setOffset(event.target.value)} />
          </Field>
          {timing.problem && !timing.measuring && <p className="text-danger">The last measurement didn&apos;t work: {timing.problem}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save timing"}
            </Button>
            <Button type="button" variant="outline" disabled={pending || timing.measuring} onClick={() => startTransition(async () => setResult(await measureLyricsTimingAction()))}>
              Measure it for me
            </Button>
            {result?.message && (
              <p role="status" className={result.ok ? "text-success" : "text-danger"}>
                {result.message}
              </p>
            )}
          </div>
          <p className="text-xs text-muted">Measuring listens to your stream until the next song starts, then compares that with what AzuraCast reports. It can take a few minutes.</p>
        </CardContent>
      </Card>
    </form>
  );
}

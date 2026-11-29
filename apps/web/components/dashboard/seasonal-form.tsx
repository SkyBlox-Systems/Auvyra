"use client";

import { Button, Card, CardContent, CardHeader, CardTitle, Input, Select } from "@auvyra/ui";
import { useState, useSyncExternalStore, useTransition } from "react";
import { saveSeasonalAction } from "@/app/dashboard/seasonal-actions";
import { fromLocalInput, toLocalInput } from "@/lib/format";
import type { FormResult } from "@/lib/forms";
import { SEASONAL_SCHEMES, seasonalStatus, usualSeason, type SeasonalConfig, type SeasonalScheme } from "@/lib/seasonal";
import { Field } from "./ui";

const subscribeNever = () => () => undefined;

/** Where the saved theme stands right now, so one that has run out is not mistaken for one that is on. */
function SeasonState({ saved }: { saved: SeasonalConfig }) {
  // The time and the reader's own date format only exist in the browser.
  const inBrowser = useSyncExternalStore(subscribeNever, () => true, () => false);
  if (!inBrowser) return null;
  const status = seasonalStatus(saved);
  const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  const text = {
    off: "Off. Your website has its usual look.",
    on: saved.endsAt ? `On now. Your website goes back to normal ${when(saved.endsAt)}.` : "On now, until you switch it off.",
    scheduled: `Scheduled. It starts ${when(saved.startsAt)}.`,
    ended: `Finished ${when(saved.endsAt)}. Your website has its usual look again.`,
  }[status];
  return (
    <p role="status" className={status === "on" ? "text-sm font-medium text-success" : "text-sm text-muted"}>
      {text}
    </p>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>
        {label}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export function SeasonalForm({ initial }: { initial: SeasonalConfig }) {
  const [values, setValues] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const set = (patch: Partial<SeasonalConfig>) => setValues((current) => ({ ...current, ...patch }));
  const scheme = SEASONAL_SCHEMES[values.colours.scheme];

  return (
    <form
      className="grid gap-4 lg:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        const submitted = values;
        startTransition(async () => {
          const outcome = await saveSeasonalAction(submitted);
          setResult(outcome);
          if (outcome.ok) setSaved(submitted);
        });
      }}
    >
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Christmas theme</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <Toggle label="Switch the Christmas theme on" hint="Nothing below shows on your website unless this is ticked." checked={values.enabled} onChange={(enabled) => set({ enabled })} />
          <SeasonState saved={saved} />
          <div className="grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
            <Field label="Starts" hint="Optional. Empty means straight away." error={errors.startsAt}>
              <Input type="datetime-local" value={values.startsAt ? toLocalInput(values.startsAt) : ""} onChange={(event) => set({ startsAt: event.target.value ? fromLocalInput(event.target.value) : "" })} />
            </Field>
            <Field label="Ends" hint="Optional. Your website goes back to normal by itself." error={errors.endsAt}>
              <Input type="datetime-local" value={values.endsAt ? toLocalInput(values.endsAt) : ""} onChange={(event) => set({ endsAt: event.target.value ? fromLocalInput(event.target.value) : "" })} />
            </Field>
          </div>
          <div>
            <Button type="button" variant="outline" size="sm" onClick={() => set(usualSeason())}>
              Use 1 December to 6 January
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Falling snow</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <Toggle label="Let it snow across the website" hint="Visitors who ask their device for less motion do not see it." checked={values.snow.enabled} onChange={(enabled) => set({ snow: { ...values.snow, enabled } })} />
          <Field label={`How much snow: ${values.snow.amount < 30 ? "a light flurry" : values.snow.amount < 70 ? "a steady fall" : "a blizzard"}`}>
            <input
              type="range"
              min={10}
              max={100}
              step={5}
              className="w-full accent-primary"
              disabled={!values.snow.enabled}
              value={values.snow.amount}
              onChange={(event) => set({ snow: { ...values.snow, amount: Number(event.target.value) } })}
            />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Festive colours</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <Toggle label="Swap your button and accent colours" hint="Your own colours come back when the theme ends. Backgrounds and fonts stay as they are." checked={values.colours.enabled} onChange={(enabled) => set({ colours: { ...values.colours, enabled } })} />
          <Field label="Colours">
            <Select disabled={!values.colours.enabled} value={values.colours.scheme} onChange={(event) => set({ colours: { ...values.colours, scheme: event.target.value as SeasonalScheme } })}>
              {(Object.keys(SEASONAL_SCHEMES) as SeasonalScheme[]).map((key) => (
                <option key={key} value={key}>
                  {SEASONAL_SCHEMES[key].label}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex items-center gap-2 text-xs text-muted">
            {[scheme.dark.primary, scheme.dark.accent, scheme.light.primary, scheme.light.accent].map((colour) => (
              <span key={colour} aria-hidden="true" className="size-5 rounded-full border border-border" style={{ background: colour }} />
            ))}
            Chosen to stay readable on dark and light websites.
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Decorations</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <Toggle label="A string of lights under the header" checked={values.decorations.lights} onChange={(lights) => set({ decorations: { ...values.decorations, lights } })} />
          <Toggle label="A Santa hat on your logo" checked={values.decorations.hat} onChange={(hat) => set({ decorations: { ...values.decorations, hat } })} />
          <Toggle label="Snow settled on top of cards" checked={values.decorations.cardSnow} onChange={(cardSnow) => set({ decorations: { ...values.decorations, cardSnow } })} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Countdown and greeting</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <Toggle label="Count the days until Christmas" hint="Shown at the top of every page, in your station's time zone. It disappears on Boxing Day." checked={values.countdown} onChange={(countdown) => set({ countdown })} />
          <Toggle label="Show a greeting from the station" checked={values.greeting.enabled} onChange={(enabled) => set({ greeting: { ...values.greeting, enabled } })} />
          <Field label="Greeting" error={errors["greeting.text"]}>
            <Input maxLength={160} placeholder="Merry Christmas from all of us" disabled={!values.greeting.enabled} value={values.greeting.text} onChange={(event) => set({ greeting: { ...values.greeting, text: event.target.value } })} />
          </Field>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-3 lg:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save seasonal theme"}
        </Button>
        <a href="/" target="_blank" rel="noreferrer" className="text-sm text-secondary underline underline-offset-2">
          Open your website
        </a>
        {result?.message && (
          <p role="status" className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
            {result.message}
          </p>
        )}
      </div>
    </form>
  );
}

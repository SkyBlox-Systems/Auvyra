"use client";

import { Button, Card, CardContent, CardHeader, CardTitle, Input, Select } from "@auvyra/ui";
import { CalendarDays, Globe, Heart, Mail, MessageCircle, Music, Newspaper, Play, Radio, ShoppingCart, Ticket, Trash2, type LucideIcon } from "lucide-react";
import { useState, useTransition } from "react";
import { saveAppOptionsAction } from "@/app/dashboard/app-actions";
import { APP_LINK_ICONS, MOST_APP_LINKS, type AppLinkIcon, type AppOptions } from "@/lib/app-options";
import { readableInk } from "@/lib/branding";
import type { FormResult } from "@/lib/forms";
import { Field } from "./ui";

const ICONS: Record<AppLinkIcon, LucideIcon> = { globe: Globe, heart: Heart, cart: ShoppingCart, ticket: Ticket, chat: MessageCircle, mail: Mail };

function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span>
        {label}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

/** A drawing of the app's Listen screen with these settings, so a change can be seen before it is saved. */
function PhonePreview({ values, station }: { values: AppOptions; station: { name: string; tagline: string; primary: string; logoUrl: string | null; requests: boolean } }) {
  const accent = /^#[0-9a-f]{6}$/i.test(values.accent) ? values.accent : station.primary;
  const ink = readableInk(accent);
  const simple = values.startIn === "simple";
  const tabs = [
    { label: "Listen", icon: Radio, on: true },
    { label: "Schedule", icon: CalendarDays, on: values.schedule },
    { label: "News", icon: Newspaper, on: values.news },
    { label: "Requests", icon: Music, on: station.requests },
  ].filter((tab) => tab.on);
  return (
    <div aria-label="Preview of the app" role="img" className="mx-auto w-64 shrink-0 rounded-[2rem] border-8 border-[#1d1d2a] bg-[#09090f] p-4 text-[#f4f4f8] shadow-xl">
      <div className="flex items-center gap-2">
        {station.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- the station's own logo, from any address
          <img src={station.logoUrl} alt="" className="size-8 rounded-md object-contain" />
        ) : (
          <span className="grid size-8 place-items-center rounded-md" style={{ background: accent, color: ink }}>
            <Radio className="size-4" aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{station.name}</p>
          <p className="truncate text-[0.6875rem] text-[#9c9cb4]">{values.welcome || station.tagline || "Live radio"}</p>
        </div>
      </div>
      <div className={simple ? "mx-auto mt-5 size-36 rounded-2xl bg-[#1c1c29]" : "mt-4 h-28 rounded-xl bg-[#1c1c29]"} />
      <p className={simple ? "mt-4 text-center text-lg font-bold" : "mt-3 text-sm font-semibold"}>Paper Satellites</p>
      <p className={simple ? "text-center text-sm text-[#9c9cb4]" : "text-xs text-[#9c9cb4]"}>
        Halcyon Wire{values.listenerCount && !simple ? " · 342 listening" : ""}
      </p>
      {values.visualiser && !simple && (
        <div className="mt-3 flex h-6 items-end gap-0.5" aria-hidden="true">
          {[5, 9, 14, 8, 12, 18, 10, 6, 13, 16, 9, 5, 11, 15, 7, 12].map((height, index) => (
            <span key={index} className="flex-1 rounded-sm" style={{ height, background: accent, opacity: 0.75 }} />
          ))}
        </div>
      )}
      <div className={simple ? "mx-auto mt-5 grid size-20 place-items-center rounded-full" : "mt-3 flex h-10 items-center justify-center gap-2 rounded-full text-sm font-semibold"} style={{ background: accent, color: ink }}>
        <Play className={simple ? "size-8" : "size-4"} aria-hidden="true" />
        {!simple && "Listen live"}
      </div>
      {values.recentlyPlayed && !simple && (
        <div className="mt-4 grid gap-1.5">
          <p className="text-[0.625rem] font-bold tracking-widest text-[#6b6b82] uppercase">Recently played</p>
          {["Low Tide", "Harbour Lights"].map((title) => (
            <div key={title} className="flex items-center gap-2 text-xs">
              <span className="size-6 rounded bg-[#1c1c29]" />
              {title}
            </div>
          ))}
        </div>
      )}
      {values.links.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-1.5">
          {values.links.map((link, index) => {
            const Icon = ICONS[link.icon];
            return (
              <span key={index} className="inline-flex items-center gap-1 rounded-full border border-[#262636] px-2 py-1 text-[0.6875rem]">
                <Icon className="size-3" style={{ color: accent }} aria-hidden="true" />
                {link.label || "Link"}
              </span>
            );
          })}
        </div>
      )}
      {!simple && (
        <div className="mt-4 flex justify-around border-t border-[#262636] pt-2">
          {tabs.map((tab, index) => (
            <span key={tab.label} className="grid justify-items-center gap-0.5 text-[0.5625rem]" style={{ color: index === 0 ? accent : "#9c9cb4" }}>
              <tab.icon className="size-4" aria-hidden="true" />
              {tab.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function AppOptionsForm({ initial, station }: { initial: AppOptions; station: { name: string; tagline: string; primary: string; logoUrl: string | null; requests: boolean } }) {
  const [values, setValues] = useState(initial);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const set = (patch: Partial<AppOptions>) => setValues((current) => ({ ...current, ...patch }));
  const setLink = (index: number, patch: Partial<AppOptions["links"][number]>) => set({ links: values.links.map((link, at) => (at === index ? { ...link, ...patch } : link)) });

  return (
    <form
      className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]"
      onSubmit={(event) => {
        event.preventDefault();
        const submitted = values;
        startTransition(async () => setResult(await saveAppOptionsAction(submitted)));
      }}
    >
      <div className="grid content-start gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Look</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <Field label="App colour" hint="For buttons and highlights. Leave empty to use your station's colour. A colour too dark to see on the app's dark background is replaced by Auvyra's purple." error={errors.accent}>
              <div className="flex items-center gap-2">
                <input type="color" aria-label="Pick the app colour" className="size-10 shrink-0 rounded-md border border-border bg-transparent" value={/^#[0-9a-f]{6}$/i.test(values.accent) ? values.accent : station.primary} onChange={(event) => set({ accent: event.target.value })} />
                <Input placeholder={station.primary} maxLength={7} value={values.accent} onChange={(event) => set({ accent: event.target.value })} />
                {values.accent && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => set({ accent: "" })}>
                    Use the station&apos;s
                  </Button>
                )}
              </div>
            </Field>
            <Field label="Welcome line" hint="Shown under your station's name. Leave empty to use your tagline." error={errors.welcome}>
              <Input maxLength={120} placeholder={station.tagline} value={values.welcome} onChange={(event) => set({ welcome: event.target.value })} />
            </Field>
            <Field label="New listeners start in" hint="Simple is one screen with a very large play button. Advanced is the whole app. Listeners can change it in the app's settings.">
              <Select value={values.startIn} onChange={(event) => set({ startIn: event.target.value as AppOptions["startIn"] })}>
                <option value="ask">Let them choose</option>
                <option value="simple">Simple</option>
                <option value="advanced">Advanced</option>
              </Select>
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>What listeners see</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <Toggle label="Schedule tab" checked={values.schedule} onChange={(schedule) => set({ schedule })} />
            <Toggle label="News tab" checked={values.news} onChange={(news) => set({ news })} />
            <Toggle label="Recently played" hint="On the Listen screen." checked={values.recentlyPlayed} onChange={(recentlyPlayed) => set({ recentlyPlayed })} />
            <Toggle label="Listener count" hint="Also follows your website's own setting." checked={values.listenerCount} onChange={(listenerCount) => set({ listenerCount })} />
            <Toggle label="Visualiser" hint="Bars that move with the music." checked={values.visualiser} onChange={(visualiser) => set({ visualiser })} />
            <p className="text-xs text-muted sm:col-span-2">Song requests and shoutouts follow the switches for your website, under Site Builder, Features.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Your links</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <p className="text-xs text-muted">Up to {MOST_APP_LINKS} buttons on the Listen screen, such as your shop or a donation page. They open in the phone&apos;s browser.</p>
            {values.links.map((link, index) => (
              <div key={index} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1.4fr)_auto] sm:items-start">
                <Select aria-label={`Link ${index + 1} icon`} value={link.icon} onChange={(event) => setLink(index, { icon: event.target.value as AppLinkIcon })}>
                  {(Object.keys(APP_LINK_ICONS) as AppLinkIcon[]).map((icon) => (
                    <option key={icon} value={icon}>
                      {APP_LINK_ICONS[icon]}
                    </option>
                  ))}
                </Select>
                <Field label="" error={errors[`links.${index}.label`]}>
                  <Input aria-label={`Link ${index + 1} label`} maxLength={24} placeholder="Shop" value={link.label} onChange={(event) => setLink(index, { label: event.target.value })} />
                </Field>
                <Field label="" error={errors[`links.${index}.url`]}>
                  <Input aria-label={`Link ${index + 1} address`} type="url" placeholder="https://" value={link.url} onChange={(event) => setLink(index, { url: event.target.value })} />
                </Field>
                <Button type="button" variant="ghost" size="sm" aria-label={`Remove link ${index + 1}`} onClick={() => set({ links: values.links.filter((_, at) => at !== index) })}>
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            ))}
            {values.links.length < MOST_APP_LINKS && (
              <div>
                <Button type="button" variant="secondary" size="sm" onClick={() => set({ links: [...values.links, { label: "", url: "", icon: "globe" }] })}>
                  Add a link
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save app settings"}
          </Button>
          {result?.message && (
            <p role="status" className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
              {result.message}
            </p>
          )}
        </div>
      </div>

      <div className="xl:sticky xl:top-20 xl:self-start">
        <PhonePreview values={values} station={station} />
        <p className="mt-3 text-center text-xs text-muted">A sketch, not the app itself. Listeners see changes the next time they open the app.</p>
      </div>
    </form>
  );
}

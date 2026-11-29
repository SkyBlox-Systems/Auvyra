"use client";

import { cn } from "@auvyra/ui";
import { Pause, Play, SkipBack, Trash2, Upload, Volume2, VolumeX, X } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { CART_KEYS } from "@/lib/live/carts";
import { clock, faderDecibels, meterPosition } from "@/lib/live/math";

/** A panel on the desk. */
export function Panel({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn("flex min-h-0 flex-col rounded-xl border border-border bg-surface", className)}>
      <header className="flex min-h-11 items-center justify-between gap-3 border-b border-border px-4 py-2">
        <h2 className="text-xs font-semibold tracking-[0.14em] text-muted uppercase">{title}</h2>
        {action}
      </header>
      <div className="min-h-0 flex-1 p-4">{children}</div>
    </section>
  );
}

/** A tall meter in decibels: green, amber from -9, red from -3, the way a desk shows it. */
export function Meter({ decibels, label, className }: { decibels: number; label: string; className?: string }) {
  const height = meterPosition(decibels);
  return (
    <div role="meter" aria-label={label} aria-valuemin={-60} aria-valuemax={0} aria-valuenow={Math.round(Math.max(-60, Math.min(0, decibels)))} className={cn("relative w-2.5 overflow-hidden rounded-full bg-elevated", className)}>
      <div
        className="absolute inset-x-0 bottom-0 rounded-full"
        style={{
          height: `${height}%`,
          // The colours sit at fixed heights, so the bar grows into amber and red and does not change colour all at once.
          background: "linear-gradient(to top, var(--color-success) 0, var(--color-success) 84%, var(--color-warning) 86%, var(--color-warning) 94%, var(--color-danger) 96%)",
          backgroundSize: `100% ${height > 0 ? (100 / height) * 100 : 100}%`,
          backgroundPosition: "bottom",
        }}
      />
    </div>
  );
}

export function Toggle({ pressed, onChange, children, tone = "primary", disabled, label }: { pressed: boolean; onChange: (next: boolean) => void; children: ReactNode; tone?: "primary" | "danger"; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!pressed)}
      className={cn(
        "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors disabled:opacity-50",
        pressed ? (tone === "danger" ? "border-danger bg-danger text-white" : "border-primary bg-primary text-primary-foreground") : "border-border bg-elevated text-muted hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

export function ToneSlider({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="grid grid-cols-[2.5rem_1fr_2.5rem] items-center gap-2 text-xs text-muted">
      {label}
      <input type="range" min={-12} max={12} step={1} value={value} onChange={(event) => onChange(Number(event.target.value))} onDoubleClick={() => onChange(0)} className="w-full accent-primary" />
      <span className="text-right tabular-nums">{value > 0 ? `+${value}` : value}</span>
    </label>
  );
}

export interface StripProps {
  name: string;
  decibels: number;
  position: number;
  muted: boolean;
  onFader: (position: number) => void;
  onMuted: (muted: boolean) => void;
  /** For a source that has to be switched on, like a microphone. */
  power?: { on: boolean; onChange: (on: boolean) => void; label: string };
  /** Whether this channel's tone and options are open beneath the mixer. */
  selected: boolean;
  onSelect: () => void;
}

/** One channel of the mixer: meter, fader, mute, tone, and whatever is special to that source. */
export function ChannelStrip({ name, decibels, position, muted, onFader, onMuted, power, selected, onSelect }: StripProps) {
  const off = power !== undefined && !power.on;
  return (
    <div role="group" aria-label={name} className={cn("flex w-[5.5rem] shrink-0 flex-col items-center gap-2 rounded-lg border border-border bg-background/50 p-2", off && "opacity-60")}>
      <p className="w-full truncate text-center text-xs font-semibold" title={name}>
        {name}
      </p>
      {power && (
        <Toggle pressed={power.on} onChange={power.onChange} label={power.label}>
          {power.on ? "On" : "Off"}
        </Toggle>
      )}
      <div className="flex h-44 items-stretch gap-2">
        <Meter decibels={off ? -100 : decibels} label={`${name} level`} />
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={position}
          aria-label={`${name} fader`}
          aria-valuetext={faderDecibels(position)}
          onChange={(event) => onFader(Number(event.target.value))}
          onDoubleClick={() => onFader(75)}
          className="desk-fader accent-primary"
        />
      </div>
      <p className="text-[0.6875rem] text-muted tabular-nums">{faderDecibels(position)}</p>
      <Toggle pressed={muted} onChange={onMuted} tone="danger" label={`Mute ${name}`}>
        {muted ? <VolumeX className="size-3.5" aria-hidden="true" /> : <Volume2 className="size-3.5" aria-hidden="true" />}
        {muted ? "Muted" : "Mute"}
      </Toggle>
      <Toggle pressed={selected} onChange={() => onSelect()} label={`Tone and options for ${name}`}>
        Tone
      </Toggle>
    </div>
  );
}

export interface DeckView {
  name: string | null;
  playing: boolean;
  time: number;
  duration: number;
}

/** One of the two players. */
export function Deck({ label, view, onLoad, onToggle, onCue, onSeek, onEject }: { label: string; view: DeckView; onLoad: (file: File) => void; onToggle: () => void; onCue: () => void; onSeek: (time: number) => void; onEject: () => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const left = Math.max(0, view.duration - view.time);
  const ending = view.playing && Number.isFinite(view.duration) && left < 20;
  return (
    <div
      role="group"
      aria-label={label}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const file = [...event.dataTransfer.files].find((item) => item.type.startsWith("audio/"));
        if (file) onLoad(file);
      }}
      className={cn("grid gap-3 rounded-lg border bg-background/50 p-3", over ? "border-primary" : view.playing ? "border-success/60" : "border-border")}
    >
      <input ref={picker} type="file" accept="audio/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => (event.target.files?.[0] && onLoad(event.target.files[0]), (event.target.value = ""))} />
      <div className="flex items-center gap-2">
        <span className="grid size-7 shrink-0 place-items-center rounded-md bg-elevated text-xs font-bold">{label.slice(-1)}</span>
        <p className={cn("min-w-0 flex-1 truncate text-sm", view.name ? "font-medium" : "text-muted")} title={view.name ?? undefined}>
          {view.name ?? "Drop a track here, or load one"}
        </p>
        {view.name && (
          <button type="button" aria-label={`Eject ${label}`} onClick={onEject} className="text-muted hover:text-foreground">
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
      <input
        type="range"
        min={0}
        max={Number.isFinite(view.duration) && view.duration > 0 ? view.duration : 1}
        step={0.5}
        value={Math.min(view.time, Number.isFinite(view.duration) ? view.duration : 0)}
        disabled={!view.name}
        aria-label={`${label} position`}
        aria-valuetext={`${clock(view.time)} of ${clock(view.duration || 0)}`}
        onChange={(event) => onSeek(Number(event.target.value))}
        className="w-full accent-primary"
      />
      <div className="flex items-center gap-2">
        <button type="button" disabled={!view.name} onClick={onToggle} aria-label={view.playing ? `Pause ${label}` : `Play ${label}`} className="grid size-10 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-40">
          {view.playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4 translate-x-px" aria-hidden="true" />}
        </button>
        <button type="button" disabled={!view.name} onClick={onCue} aria-label={`Back to the start of ${label}`} className="grid size-9 place-items-center rounded-full border border-border text-muted hover:text-foreground disabled:opacity-40">
          <SkipBack className="size-4" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => picker.current?.click()} className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs text-muted hover:text-foreground">
          <Upload className="size-3.5" aria-hidden="true" /> Load
        </button>
        <p className="ml-auto text-right font-mono text-sm tabular-nums">
          {clock(view.time)}
          <span className={cn("block text-xs", ending ? "font-semibold text-warning" : "text-muted")}>-{clock(left)}</span>
        </p>
      </div>
    </div>
  );
}

export interface CartView {
  name: string | null;
  playing: boolean;
}

/** The jingle wall: twelve pads, each with a key. */
export function CartWall({ carts, editing, onFire, onLoad, onClear }: { carts: CartView[]; editing: boolean; onFire: (slot: number) => void; onLoad: (slot: number, file: File) => void; onClear: (slot: number) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const target = useRef(0);
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      <input ref={picker} type="file" accept="audio/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => (event.target.files?.[0] && onLoad(target.current, event.target.files[0]), (event.target.value = ""))} />
      {carts.map((cart, slot) => (
        <div key={slot} className="relative">
          <button
            type="button"
            aria-pressed={cart.name ? cart.playing : undefined}
            aria-label={cart.name ? `${cart.playing ? "Stop" : "Play"} ${cart.name}, key ${CART_KEYS[slot]}` : `Empty pad ${slot + 1}: choose a sound`}
            onClick={() => {
              if (cart.name && !editing) return onFire(slot);
              target.current = slot;
              picker.current?.click();
            }}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const file = [...event.dataTransfer.files].find((item) => item.type.startsWith("audio/"));
              if (file) onLoad(slot, file);
            }}
            className={cn(
              "flex h-16 w-full flex-col justify-between rounded-lg border p-2 text-left transition-colors",
              cart.playing ? "border-success bg-success/20" : cart.name ? "border-border bg-elevated hover:border-primary" : "border-dashed border-border text-muted hover:text-foreground",
            )}
          >
            <span className="line-clamp-2 text-xs leading-tight font-medium wrap-anywhere">{cart.name ?? "Add a sound"}</span>
            <kbd className="self-end rounded border border-border px-1 font-mono text-[0.625rem] text-muted">{CART_KEYS[slot]}</kbd>
          </button>
          {editing && cart.name && (
            <button type="button" aria-label={`Remove ${cart.name}`} onClick={() => onClear(slot)} className="absolute -top-1.5 -right-1.5 grid size-6 place-items-center rounded-full border border-border bg-background text-muted hover:text-danger">
              <Trash2 className="size-3" aria-hidden="true" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

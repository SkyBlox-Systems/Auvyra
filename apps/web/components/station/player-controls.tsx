"use client";

import { Button, cn, SignalBars } from "@auvyra/ui";
import { CircleAlert, Disc3, Loader2, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { formatDuration } from "@/lib/format";
import { useEffect, useRef, useState } from "react";
import { useT } from "./i18n";
import { usePlayer } from "./player-provider";
import { LikeButton } from "./track-actions";

const OVERRUN_GRACE_SECONDS = 60;
/** Height of the sticky header, which hides anything scrolled beneath it. */
const HEADER_OFFSET = "-64px 0px 0px 0px";

/** Marks a page's main controls, so PlayerBar steps aside while they are on screen. */
export function useDeckMarker() {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry?.isIntersecting ?? true), { rootMargin: HEADER_OFFSET });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  return { ref, marker: { "data-player-deck": visible ? "visible" : "hidden" } };
}

/**
 * The main play control. With `labelled`, it says what it does ("Listen live", "Connecting…", "Stop")
 * rather than relying on the icon, which is what the big controls on the homepage and in the bar use.
 */
export function PlayToggle({ size = "default", labelled = false, className }: { size?: "default" | "large"; labelled?: boolean; className?: string }) {
  const { view, status, play, stop } = usePlayer();
  const t = useT();
  const active = status === "playing" || status === "connecting";
  // Nothing to play, so no dead button: the message beside it explains why.
  if (view?.state !== "ok" || view.streams.length === 0) return null;

  const icon = status === "connecting" ? <Loader2 className="animate-spin" /> : status === "playing" ? <Pause /> : <Play className="translate-x-px" />;
  if (labelled) {
    return (
      <Button
        type="button"
        onClick={active ? stop : play}
        aria-label={active ? t("Stop listening") : t("Listen live")}
        className={cn("rounded-full font-semibold", size === "large" ? "h-14 gap-2.5 px-7 text-base [&_svg]:size-5" : "h-11 gap-2 px-5 [&_svg]:size-4", className)}
      >
        {icon}
        <span aria-hidden="true">{status === "connecting" ? t("Connecting…") : status === "playing" ? t("Stop") : t("Listen live")}</span>
      </Button>
    );
  }
  return (
    <Button
      type="button"
      onClick={active ? stop : play}
      aria-label={active ? t("Stop listening") : t("Listen live")}
      title={active ? t("Stop listening") : t("Listen live")}
      className={cn(size === "large" ? "size-16 rounded-full [&_svg]:size-7" : "size-11 rounded-full [&_svg]:size-5", "px-0", className)}
    >
      {icon}
    </Button>
  );
}

/** What the stream is doing, in words: Offline, Reconnecting, Connecting, Playing, Live or On air. */
export function LiveStatus({ className }: { className?: string }) {
  const { view, status, reconnecting, error } = usePlayer();
  const t = useT();
  const ok = view?.state === "ok";
  const state =
    !ok || !view.isOnline
      ? { label: t("Offline"), tone: "bg-muted", text: "text-muted", pulse: false }
      : error
        ? { label: t("Stream problem"), tone: "bg-danger", text: "text-danger", pulse: false }
        : reconnecting
          ? { label: t("Reconnecting…"), tone: "bg-warning", text: "text-warning", pulse: true }
          : status === "connecting"
            ? { label: t("Connecting…"), tone: "bg-warning", text: "text-warning", pulse: true }
            : status === "playing"
              ? { label: view.live.isLive ? t("Playing · Live") : t("Playing"), tone: "bg-success", text: "text-success", pulse: true }
              : view.live.isLive
                ? { label: t("Live"), tone: "bg-danger", text: "text-foreground", pulse: true }
                : { label: t("On air"), tone: "bg-success", text: "text-foreground", pulse: false };
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-2 rounded-full border border-border-strong bg-background/60 px-3 py-1 text-sm font-semibold", state.text, className)}>
      <span className={cn("size-2 rounded-full", state.tone, state.pulse && "animate-pulse-dot")} aria-hidden="true" />
      {state.label}
    </span>
  );
}

export function Artwork({ art, className }: { art: string | null | undefined; className?: string }) {
  return art ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={art} alt="" className={cn("rounded-md object-cover", className)} />
  ) : (
    <span className={cn("grid place-items-center rounded-md bg-elevated text-muted", className)}>
      <Disc3 className="size-1/2" aria-hidden="true" />
    </span>
  );
}

export function VolumeControl({ className }: { className?: string }) {
  const { volume, setVolume } = usePlayer();
  const t = useT();
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <button
        type="button"
        aria-label={volume === 0 ? t("Unmute") : t("Mute")}
        title={volume === 0 ? t("Unmute") : t("Mute")}
        className="grid size-9 place-items-center rounded-full text-muted transition-colors hover:bg-elevated hover:text-foreground"
        onClick={() => setVolume(volume === 0 ? 0.8 : 0)}
      >
        {volume === 0 ? <VolumeX className="size-4" aria-hidden="true" /> : <Volume2 className="size-4" aria-hidden="true" />}
      </button>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={volume}
        aria-label={t("Volume")}
        aria-valuetext={`${Math.round(volume * 100)}%`}
        onChange={(event) => setVolume(Number(event.target.value))}
        className="h-1.5 w-28 cursor-pointer accent-primary"
      />
    </div>
  );
}

function TrackLine({ className }: { className?: string }) {
  const { view, reconnecting } = usePlayer();
  const t = useT();
  const song = view?.state === "ok" ? view.song : null;
  const fallback = view?.state === "ok" && !view.hasTrackInfo ? t("Live stream") : t("Nothing playing right now");
  return (
    <div className={cn("min-w-0", className)}>
      <p className="truncate text-sm font-medium">{song?.title ?? fallback}</p>
      <p className="truncate text-xs text-muted">{reconnecting ? t("Reconnecting…") : song?.artist || " "}</p>
    </div>
  );
}

/**
 * Stays on screen across the whole site. The homepage and Listen page have the
 * same controls, so the bar steps aside while those are on screen, unless it has
 * an error to report. CSS does this because the server renders the bar too.
 */
export function PlayerBar({ compact = false }: { compact?: boolean }) {
  const { view, status, error, play, features } = usePlayer();
  const t = useT();
  if (view?.state !== "ok") return null;
  const live = view.live.isLive;
  const song = view.song;

  return (
    <aside
      aria-label={t("Live player")}
      className={cn(
        "fixed z-40 border-border-strong bg-surface/80 shadow-[0_-12px_32px_-16px_rgb(0_0_0/0.7)] backdrop-blur-xl backdrop-saturate-150",
        compact ? "right-3 bottom-3 w-80 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl border shadow-lg" : "inset-x-0 bottom-0 border-t",
        !error && "group-has-[[data-player-deck=visible]]/station:hidden",
      )}
    >
      {error && (
        <p role="alert" className="flex items-center justify-center gap-2 border-b border-border bg-danger/10 px-4 py-1.5 text-xs text-danger">
          <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          {t(error)}
          <button type="button" onClick={play} className="underline underline-offset-2">
            {t("Try again")}
          </button>
        </p>
      )}
      <div className={cn("mx-auto flex items-center gap-3", compact ? "h-14 px-2" : "site-width h-[4.5rem] px-4 sm:px-8")}>
        {compact ? (
          <PlayToggle />
        ) : (
          <>
            <PlayToggle className="sm:hidden" />
            <PlayToggle labelled className="hidden sm:inline-flex" />
          </>
        )}
        <Artwork art={song?.art} className={cn("shrink-0", compact ? "size-9" : "size-11")} />
        <TrackLine className="flex-1" />
        {!compact && view.next && (
          <p className="hidden max-w-56 min-w-0 shrink items-center gap-2 text-xs text-muted xl:flex">
            <Artwork art={view.next.art} className="size-8 shrink-0" />
            <span className="min-w-0 truncate">
              {t("Next:")} <span className="text-foreground">{view.next.title}</span>
            </span>
          </p>
        )}
        {!compact && features.likes && song && <LikeButton track={`${song.artist} ${song.title}`} className="hidden sm:inline-flex" />}
        {!compact && live && (view.live.host?.name || view.live.streamerName) && <span className="hidden shrink-0 text-sm text-muted lg:inline">{t("with {name}", { name: view.live.host?.name || view.live.streamerName })}</span>}
        {!compact && <LiveStatus className="hidden sm:inline-flex" />}
        {!compact && status === "playing" && <SignalBars className="hidden text-secondary lg:inline-flex" />}
        {!compact && <VolumeControl className="hidden md:flex" />}
      </div>
    </aside>
  );
}

/** The track on air as a card, for placing anywhere on a page. */
export function NowPlayingCard() {
  const { view } = usePlayer();
  const t = useT();
  if (view?.state !== "ok") return null;
  const song = view.song;
  return (
    <div className="site-card flex items-center gap-4 rounded-lg border border-border bg-surface p-4">
      <Artwork art={song?.art} className="size-20 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium tracking-[0.12em] text-secondary uppercase">{view.live.isLive ? t("Live now") : t("Now playing")}</p>
        <TrackLine className="mt-1" />
        {song && <Progress playedAt={song.playedAt} duration={song.duration} className="mt-2" />}
      </div>
      <PlayToggle />
    </div>
  );
}

export function Progress({ playedAt, duration, className = "mt-4" }: { playedAt: number; duration: number; className?: string }) {
  const [now, setNow] = useState<number | null>(null);
  const t = useT();
  useEffect(() => {
    const tick = () => setNow(Math.floor(Date.now() / 1000));
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  // Well past the end means AzuraCast has stopped reporting tracks, so a full bar would mislead.
  if (now === null || duration <= 0 || now - playedAt > duration + OVERRUN_GRACE_SECONDS) return null;
  const elapsed = Math.min(duration, Math.max(0, now - playedAt));
  return (
    <div className={className}>
      <div
        role="progressbar"
        aria-label={t("How far through the song (live radio, so it can't be skipped)")}
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-valuenow={elapsed}
        title={t("Song progress. It's live radio, so it can't be skipped.")}
        className="h-1.5 overflow-hidden rounded-full bg-elevated"
      >
        <div className="h-full origin-left rounded-full bg-primary transition-transform duration-1000 ease-linear" style={{ transform: `scaleX(${elapsed / duration})` }} />
      </div>
      <div className="mt-1.5 flex justify-between font-mono text-xs text-muted tabular-nums">
        <span>{formatDuration(elapsed)}</span>
        <span>{formatDuration(duration)}</span>
      </div>
    </div>
  );
}

/** A compact live line for pages that talk about the music without playing it. */
export function NowPlayingChip() {
  const { view } = usePlayer();
  const t = useT();
  if (view?.state !== "ok" || !view.song) return null;
  return (
    <p className="mt-5 flex w-fit max-w-full items-center gap-3 rounded-full border border-border bg-surface/80 py-1 pr-4 pl-1 text-sm backdrop-blur">
      <Artwork art={view.song.art} className="size-8 shrink-0 rounded-full" />
      <span className="min-w-0 truncate">
        <span className="text-muted">{t("Now playing:")} </span>
        {view.song.title}
        {view.song.artist && <span className="text-muted"> {t("by {artist}", { artist: view.song.artist })}</span>}
      </span>
    </p>
  );
}

export function RecentTracks() {
  const { view } = usePlayer();
  const t = useT();
  const recent = view?.state === "ok" ? view.recent : [];
  if (recent.length === 0) return <p className="text-sm text-muted">{t("Recent tracks will appear here.")}</p>;
  return (
    <ol className="grid grid-cols-1 gap-3">
      {recent.map((track) => (
        <li key={track.id} className="flex items-center gap-3">
          <Artwork art={track.art} className="size-10 shrink-0" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{track.title}</span>
            <span className="block truncate text-xs text-muted">{track.artist}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

export function UpNext() {
  const { view } = usePlayer();
  const t = useT();
  const next = view?.state === "ok" ? view.next : null;
  if (!next) return null;
  return (
    <p className="inline-flex max-w-full items-center gap-2 text-left text-sm text-muted">
      {next.art && <Artwork art={next.art} className="size-8 shrink-0" />}
      <span className="min-w-0">
        {t("Up next:")} <span className="text-foreground">{next.title}</span>
        {next.artist && ` ${t("by {artist}", { artist: next.artist })}`}
      </span>
    </p>
  );
}

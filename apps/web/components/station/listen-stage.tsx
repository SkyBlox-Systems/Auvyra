"use client";

import { Button, Select } from "@auvyra/ui";
import { Check, Copy, Download, ExternalLink, Moon } from "lucide-react";
import { useEffect, useState } from "react";
import { AudioBars } from "./audio-bars";
import { Artwork, LiveStatus, PlayToggle, Progress, UpNext, useDeckMarker, VolumeControl } from "./player-controls";
import { useT } from "./i18n";
import { usePlayer } from "./player-provider";
import { useCanCopy } from "./share-button";
import { LiveLyrics } from "./lyrics";
import { TrackActions } from "./track-actions";

const SLEEP_MINUTES = [15, 30, 60, 90, 120];

const streamLabel = (stream: { format: string | null }, index: number, t: (text: string) => string) => `${stream.format ? stream.format.toUpperCase() : t("Stream")} ${index + 1}`;

/** The event Chromium browsers fire when a site can be installed. No standard type exists for it. */
interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<unknown>;
}

/** Only appears when the browser offers it, so it never promises something that cannot happen. */
function InstallButton() {
  const [offer, setOffer] = useState<InstallPrompt | null>(null);
  const t = useT();

  useEffect(() => {
    const capture = (event: Event) => {
      event.preventDefault();
      setOffer(event as InstallPrompt);
    };
    window.addEventListener("beforeinstallprompt", capture);
    return () => window.removeEventListener("beforeinstallprompt", capture);
  }, []);

  if (!offer) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => {
        void offer.prompt();
        void offer.userChoice.finally(() => setOffer(null));
      }}
    >
      <Download aria-hidden="true" /> {t("Install app")}
    </Button>
  );
}

/** Sleep timer and stream quality, for the people who listen for hours. */
function ListenerTools() {
  const { view, features, chosenStream, chooseStream, sleepAt, setSleepTimer } = usePlayer();
  const t = useT();
  const streams = view?.state === "ok" ? view.streams : [];
  const canChoose = features.qualityPicker && streams.length > 1;

  return (
    <div className="mt-4 flex flex-wrap items-center justify-center gap-2 lg:justify-start">
      {features.sleepTimer && (
        <label className="flex items-center gap-2 text-sm text-muted">
          <Moon className="size-4" aria-hidden="true" />
          <span className="sr-only">{t("Sleep timer")}</span>
          <Select className="h-8 w-40" value={sleepAt === null ? "" : "set"} onChange={(event) => setSleepTimer(event.target.value ? Number(event.target.value) : null)}>
            <option value="">{t("No sleep timer")}</option>
            {sleepAt !== null && <option value="set">{t("Stopping soon")}</option>}
            {SLEEP_MINUTES.map((minutes) => (
              <option key={minutes} value={minutes}>
                {t("Stop after {minutes} min", { minutes })}
              </option>
            ))}
          </Select>
        </label>
      )}
      {canChoose && (
        <Select aria-label={t("Stream quality")} className="h-8 w-36" value={chosenStream ?? streams[0]?.url} onChange={(event) => chooseStream(event.target.value)}>
          {streams.map((stream, index) => (
            <option key={stream.url} value={stream.url}>
              {streamLabel(stream, index, t)}
            </option>
          ))}
        </Select>
      )}
      <InstallButton />
    </div>
  );
}

function StatusLine() {
  const { view } = usePlayer();
  const t = useT();
  if (view?.state !== "ok") return null;
  return (
    <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs font-medium tracking-[0.12em] text-secondary uppercase lg:justify-start">
      <span className="flex items-center gap-1.5">
        {view.live.isLive && <span className="animate-pulse-dot size-1.5 rounded-full bg-secondary" />}
        {view.live.isLive && view.live.host?.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={view.live.host.imageUrl} alt="" className="size-6 rounded-full object-cover ring-1 ring-secondary/60" />
        )}
        {view.live.isLive ? (view.live.host?.name || view.live.streamerName ? t("Live with {name}", { name: view.live.host?.name || view.live.streamerName }) : t("Live")) : view.isOnline ? t("On air now") : t("Off air")}
      </span>
      {view.listeners !== null && <span className="text-muted tabular-nums">{t("{count} listening now", { count: view.listeners })}</span>}
    </p>
  );
}

/** The top of the Listen page: the track, the controls, and the music as bars. */
export function ListenStage({ heading }: { heading: string }) {
  const { view } = usePlayer();
  const t = useT();
  const { ref, marker } = useDeckMarker();
  const available = view?.state === "ok";
  const song = available ? view.song : null;

  return (
    <section aria-label={t("Now playing")} className="relative overflow-hidden border-b border-border">
      {song?.art && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={song.art} alt="" className="absolute inset-0 size-full scale-125 object-cover opacity-20 blur-3xl" />
      )}
      <div
        className="absolute inset-0"
        style={{ backgroundImage: "radial-gradient(70% 90% at 25% 0%, color-mix(in srgb, var(--primary) 20%, transparent), transparent)" }}
      />
      <div className="relative mx-auto grid site-width grid-cols-1 items-center gap-6 px-4 pt-10 sm:px-8 lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-10 lg:pt-14">
        <Artwork art={song?.art} className="mx-auto size-48 rounded-xl shadow-2xl shadow-black/50 sm:size-64 lg:size-72" />
        <div className="min-w-0 text-center lg:text-left">
          <h1 className="mb-3 text-sm font-medium text-muted">{heading}</h1>
          <StatusLine />
          {available ? (
            <>
              <p className="mt-2 line-clamp-2 font-display text-[clamp(2rem,5vw,3.5rem)] leading-[1.05] font-semibold tracking-tight wrap-anywhere">
                {song?.title ?? (view.hasTrackInfo ? t("Nothing playing right now") : t("Live stream"))}
              </p>
              <p className="mt-2 truncate text-lg text-muted">
                {view.hasTrackInfo ? (
                  <>
                    {song?.artist}
                    {song?.album && <span className="text-base"> · {song.album}</span>}
                  </>
                ) : (
                  t("Track details are not available right now.")
                )}
              </p>
              {song && <Progress playedAt={song.playedAt} duration={song.duration} className="mx-auto mt-5 max-w-xl lg:mx-0" />}
              <div ref={ref} {...marker} className="mt-5 flex flex-wrap items-center justify-center gap-5 lg:justify-start">
                <PlayToggle size="large" labelled className="deck-play" />
                <LiveStatus />
                <VolumeControl />
                <TrackActions />
              </div>
              <LiveLyrics className="mt-6" />
              <ListenerTools />
              <div className="mt-4">
                <UpNext />
              </div>
            </>
          ) : (
            <p className="text-muted">{t("The live stream is not available right now. Check back soon.")}</p>
          )}
        </div>
      </div>
      <AudioBars className="relative mt-8 h-24 opacity-80 sm:h-32" />
    </section>
  );
}

function StreamRow({ url, format }: { url: string; format: string | null }) {
  const canCopy = useCanCopy();
  const [copied, setCopied] = useState(false);
  const t = useT();

  async function copy() {
    try {
      // A stream passed through this website has an address on it, which a media player needs in full.
      await navigator.clipboard.writeText(new URL(url, window.location.href).href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // A browser can still refuse. The link beside this works either way.
    }
  }

  return (
    <li className="flex items-center gap-1">
      <a href={url} target="_blank" rel="noopener noreferrer" className="flex min-w-0 flex-1 items-center gap-2 text-sm hover:text-secondary">
        <ExternalLink className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
        <span className="truncate">{format ? t("{format} stream", { format: format.toUpperCase() }) : t("Live stream")}</span>
      </a>
      {canCopy && (
        <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={copied ? t("Stream address copied") : t("Copy stream address")} onClick={() => void copy()}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        </Button>
      )}
    </li>
  );
}

/** For listening in VLC, a car stereo or anything else that takes a stream address. */
export function StreamLinks() {
  const { view } = usePlayer();
  const t = useT();
  const streams = view?.state === "ok" ? view.streams.slice(0, 4) : [];
  if (streams.length === 0) return null;
  return (
    <div>
      <p className="mb-2 text-sm text-muted">{t("Paste a stream address into any media player or internet radio.")}</p>
      <ul className="grid gap-1">
        {streams.map((stream) => (
          <StreamRow key={stream.url} {...stream} />
        ))}
      </ul>
    </div>
  );
}

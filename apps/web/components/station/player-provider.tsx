"use client";

import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useT } from "./i18n";
import { flushSync } from "react-dom";
import type { PlayerView } from "@/lib/azuracast";
import type { SiteConfig } from "@/lib/site-config";

const POLL_MS = 20_000;
/** Asked again this long after a song is due to end: AzuraCast takes a moment to move on. */
const SONG_END_SLACK_MS = 1500;
const SONG_END_RETRY_MS = 3000;
const SONG_END_RETRIES = 8;
const VOLUME_KEY = "auvyra.player.volume";
const PROBE_TIMEOUT_MS = 3000;
const CONTEXT_WAIT_MS = 300;
const FFT_SIZE = 2048;
const MAX_RECONNECTS = 6;
const RECONNECT_BASE_MS = 1500;
/** Mobile networks often stall without an error, so a long silence counts as a drop. */
const STALL_LIMIT_MS = 15_000;

export type PlayerStatus = "stopped" | "connecting" | "playing" | "error";

interface PlayerState {
  view: PlayerView | null;
  status: PlayerStatus;
  error: string | null;
  volume: number;
  /** Set while the stream can be read, for visuals that follow the music. */
  analyser: AnalyserNode | null;
  features: SiteConfig["features"];
  bars: BarLook;
  /** True while the player is finding its way back after the stream dropped. */
  reconnecting: boolean;
  /** The stream a listener picked, tried before the station's own order. */
  chosenStream: string | null;
  chooseStream: (url: string) => void;
  sleepAt: number | null;
  setSleepTimer: (minutes: number | null) => void;
  play: () => void;
  stop: () => void;
  setVolume: (volume: number) => void;
}

export interface BarLook {
  style: SiteConfig["design"]["barStyle"];
  color: SiteConfig["design"]["barColor"];
}

const PlayerContext = createContext<PlayerState | null>(null);

export function usePlayer(): PlayerState {
  const player = use(PlayerContext);
  if (!player) throw new Error("usePlayer needs a PlayerProvider");
  return player;
}

type Stream = { url: string; format: string | null };

const isHls = (stream: Stream) => stream.format === "hls" || /\.m3u8(\?|$)/i.test(stream.url);

function canPlay(audio: HTMLAudioElement, stream: Stream): boolean {
  // Only Safari plays HLS natively, so other browsers skip to the next stream.
  return !isHls(stream) || audio.canPlayType("application/vnd.apple.mpegurl") !== "";
}

/**
 * Left off on phones because audio routed through Web Audio can stop when the
 * screen locks, and keeping a radio playing matters more than the visuals.
 */
function canAnalyse(): boolean {
  return "AudioContext" in window && !matchMedia("(pointer: coarse)").matches && !matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Whether the stream sends CORS headers. Analysing a stream without them plays silence. */
async function isReadable(stream: Stream): Promise<boolean> {
  if (isHls(stream)) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    return (await fetch(stream.url, { signal: controller.signal, cache: "no-store" })).ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

function readSavedVolume(): number | null {
  try {
    const saved = Number.parseFloat(localStorage.getItem(VOLUME_KEY) ?? "");
    return saved >= 0 && saved <= 1 ? saved : null;
  } catch {
    return null;
  }
}

/** Tries each playable stream in order, so one dead mount does not silence the player. */
async function connect(
  audio: HTMLAudioElement,
  streams: Stream[],
  index: number,
  position: { current: number },
  report: (status: PlayerStatus, error: string | null, retry?: boolean) => void,
  prepare: (stream: Stream) => Promise<HTMLAudioElement | null>,
) {
  const playable = streams.filter((stream) => canPlay(audio, stream));
  const stream = playable[index];
  if (!stream) {
    report("error", index === 0 ? "This station has no stream your browser can play." : "The stream could not be reached.", index > 0);
    return;
  }
  if (window.location.protocol === "https:" && stream.url.startsWith("http:")) {
    report("error", "This stream is not available over a secure connection.");
    return;
  }
  position.current = index;
  report("connecting", null);
  const element = await prepare(stream);
  // Stopped while the stream was being checked.
  if (!element) return;
  element.src = stream.url;
  element.play().catch((reason: unknown) => {
    // A new source interrupts the previous play() promise, which is not a failure.
    if ((reason as Error).name !== "AbortError") void connect(element, streams, index + 1, position, report, prepare);
  });
}

/**
 * Lives in the station layout, which survives client-side navigation, so the
 * single audio element keeps playing while a visitor moves between pages.
 */
export function PlayerProvider({
  initial,
  features,
  bars,
  stationName,
  children,
}: {
  initial: PlayerView;
  features: SiteConfig["features"];
  bars: BarLook;
  /** For the listening label that browser extensions read. */
  stationName: string;
  children: ReactNode;
}) {
  const t = useT();
  const audioRef = useRef<HTMLAudioElement>(null);
  const attempt = useRef(0);
  const session = useRef(0);
  const context = useRef<AudioContext | null>(null);
  const routed = useRef<HTMLAudioElement | null>(null);
  const [view, setView] = useState<PlayerView | null>(initial);
  const [status, setStatus] = useState<PlayerStatus>("stopped");
  const [error, setError] = useState<string | null>(null);
  const [volume, setVolumeState] = useState(0.8);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [audioKey, setAudioKey] = useState(0);
  const [chosenStream, setChosenStream] = useState<string | null>(null);
  const [sleepAt, setSleepAt] = useState<number | null>(null);
  const reconnect = useRef(false);
  const [reconnecting, setReconnecting] = useState(false);
  // Once someone has pressed play, stopping is worth saying aloud; before that, silence.
  const [hasPlayed, setHasPlayed] = useState(false);
  const wanted = useRef(false);
  const retries = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stallTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const startRef = useRef<(index: number) => void>(() => undefined);

  const refreshView = useCallback(async (): Promise<PlayerView | null> => {
    try {
      const response = await fetch("/api/public/player", { cache: "no-store" });
      if (!response.ok) return null;
      const next = (await response.json()) as PlayerView;
      setView(next);
      return next;
    } catch {
      // A failed poll leaves the last known track on screen.
      return null;
    }
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refreshView();
    }, POLL_MS);
    // Back to a tab that was hidden: the song has probably changed.
    const onShow = () => document.visibilityState === "visible" && void refreshView();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [refreshView]);

  // The next song is asked for the moment this one is due to end, not up to 20 seconds later. If the
  // station hasn't moved on yet, it asks again every few seconds for a little while.
  const playing = view?.state === "ok" ? view.song : null;
  const playingKey = playing ? `${playing.playedAt}:${playing.duration}` : "";
  useEffect(() => {
    if (!playing || playing.duration <= 0) return;
    const wait = (playing.playedAt + playing.duration) * 1000 - Date.now() + SONG_END_SLACK_MS;
    if (wait > 15 * 60 * 1000) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const next = await refreshView();
      const same = next?.state === "ok" && next.song?.playedAt === playing.playedAt;
      if (same && tries < SONG_END_RETRIES) {
        tries += 1;
        timer = setTimeout(() => void check(), SONG_END_RETRY_MS);
      }
    };
    timer = setTimeout(() => void check(), Math.max(1000, wait));
    return () => clearTimeout(timer);
    // The song's own timing decides this, not each new copy of the same view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playingKey, refreshView]);

  useEffect(() => {
    const saved = readSavedVolume();
    const timer = saved === null ? undefined : setTimeout(() => setVolumeState(saved), 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume, audioKey]);

  const offered = view?.state === "ok" ? view.streams : null;
  const streams = useMemo(() => (offered ?? []).toSorted((a, b) => Number(b.url === chosenStream) - Number(a.url === chosenStream)), [offered, chosenStream]);

  /** Picks the route for a stream. It only analyses when that cannot silence the audio. */
  const prepare = useCallback(async (stream: Stream) => {
    const mine = session.current;
    let readable = false;
    if (context.current) {
      await Promise.race([context.current.resume().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, CONTEXT_WAIT_MS))]);
      readable = context.current.state === "running" && (await isReadable(stream));
    }
    if (mine !== session.current) return null;

    // A routed element stays routed for life, so an unreadable stream needs a new one.
    if (!readable && routed.current) {
      routed.current.pause();
      routed.current = null;
      flushSync(() => {
        setAnalyser(null);
        setAudioKey((key) => key + 1);
      });
    }
    const audio = audioRef.current;
    if (!audio) return null;
    audio.crossOrigin = readable ? "anonymous" : null;
    if (readable && context.current && routed.current !== audio) {
      const node = context.current.createAnalyser();
      node.fftSize = FFT_SIZE;
      // The default range tops out quietly enough to pin every bar on loud music.
      node.minDecibels = -90;
      node.maxDecibels = -15;
      context.current.createMediaElementSource(audio).connect(node);
      node.connect(context.current.destination);
      routed.current = audio;
      setAnalyser(node);
    }
    return audio;
  }, []);

  /** Keeps a listener on air through a dropped connection, waiting longer each time. */
  const scheduleRetry = useCallback(() => {
    if (!wanted.current || retries.current >= MAX_RECONNECTS) return false;
    retries.current += 1;
    setReconnecting(true);
    setStatus("connecting");
    setError(null);
    clearTimeout(retryTimer.current);
    retryTimer.current = setTimeout(() => startRef.current(0), RECONNECT_BASE_MS * 2 ** (retries.current - 1));
    return true;
  }, []);

  /** For a stream that failed after it started. Out of retries, it says so rather than spinning forever. */
  const recover = useCallback(() => {
    if (!wanted.current || scheduleRetry()) return;
    wanted.current = false;
    setReconnecting(false);
    setStatus("error");
    setError("The stream could not be reached.");
  }, [scheduleRetry]);

  const start = useCallback(
    (fromIndex: number) => {
      if (!audioRef.current) return;
      session.current += 1;
      void connect(
        audioRef.current,
        streams,
        fromIndex,
        attempt,
        (nextStatus, nextError, retry) => {
          if (retry && scheduleRetry()) return;
          setStatus(nextStatus);
          if (nextStatus === "playing" || nextStatus === "connecting") setHasPlayed(true);
          setError(nextError);
          if (nextStatus === "error") setReconnecting(false);
        },
        prepare,
      );
    },
    [streams, prepare, scheduleRetry],
  );

  useEffect(() => {
    startRef.current = start;
  }, [start]);

  const play = useCallback(() => {
    // Browsers only let audio start from a click, so this cannot wait for the stream check.
    if (!context.current && canAnalyse()) context.current = new AudioContext();
    wanted.current = true;
    retries.current = 0;
    start(0);
  }, [start]);

  /** Drops the connection. Live radio cannot resume, so pressing play rejoins the broadcast. */
  const stop = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    session.current += 1;
    wanted.current = false;
    clearTimeout(retryTimer.current);
    clearTimeout(stallTimer.current);
    setReconnecting(false);
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    setStatus("stopped");
  }, []);

  const chooseStream = useCallback(
    (url: string) => {
      reconnect.current = status === "playing" || status === "connecting";
      setChosenStream(url);
    },
    [status],
  );

  // `start` only changes once the new stream order is in place.
  useEffect(() => {
    if (!reconnect.current) return;
    reconnect.current = false;
    start(0);
  }, [start]);

  const setSleepTimer = useCallback((minutes: number | null) => setSleepAt(minutes === null ? null : Date.now() + minutes * 60_000), []);

  useEffect(() => {
    if (sleepAt === null) return;
    const timer = setTimeout(() => {
      stop();
      setSleepAt(null);
    }, sleepAt - Date.now());
    return () => clearTimeout(timer);
  }, [sleepAt, stop]);

  const setVolume = useCallback((next: number) => {
    setVolumeState(next);
    try {
      localStorage.setItem(VOLUME_KEY, String(next));
    } catch {
      // Private windows can refuse storage. The volume still applies for this visit.
    }
  }, []);

  const song = view?.state === "ok" ? view.song : null;
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = song
      ? new MediaMetadata({ title: song.title, artist: song.artist, artwork: song.art ? [{ src: song.art }] : [] })
      : null;
    navigator.mediaSession.setActionHandler("play", play);
    navigator.mediaSession.setActionHandler("pause", stop);
    navigator.mediaSession.setActionHandler("stop", stop);
  }, [song, play, stop]);

  const value = useMemo(
    () => ({ view, status, error, volume, analyser, features, bars, reconnecting, chosenStream, chooseStream, sleepAt, setSleepTimer, play, stop, setVolume }),
    [view, status, error, volume, analyser, features, bars, reconnecting, chosenStream, chooseStream, sleepAt, setSleepTimer, play, stop, setVolume],
  );

  return (
    <PlayerContext value={value}>
      {children}
      <audio
        key={audioKey}
        ref={audioRef}
        preload="none"
        data-testid="station-audio"
        onPlaying={() => {
          clearTimeout(stallTimer.current);
          retries.current = 0;
          setReconnecting(false);
          setStatus("playing");
        }}
        onWaiting={() => {
          setStatus((current) => (current === "playing" ? "connecting" : current));
          clearTimeout(stallTimer.current);
          if (wanted.current) stallTimer.current = setTimeout(recover, STALL_LIMIT_MS);
        }}
        // A live stream has no end, so this is the connection dropping.
        onEnded={recover}
        onError={() => {
          // Clearing `src` in stop() also fires this, with nothing left to play.
          if (audioRef.current?.getAttribute("src")) start(attempt.current + 1);
        }}
      />
      {/* Said aloud by screen readers when the player starts, stops or reconnects. Songs changing aren't, which would interrupt. */}
      <div aria-live="polite" className="sr-only" data-player-announcer>
        {reconnecting ? t("Reconnecting to the stream") : status === "connecting" ? t("Connecting to the stream") : status === "playing" ? t("Playing {station} live", { station: stationName }) : hasPlayed ? t("Stopped") : ""}
      </div>
      {/*
        What's playing, for browser extensions that show it on a listener's Discord profile (the Auvyra
        extension and PreMiD). It holds only what the page already shows.
      */}
      <div
        hidden
        data-auvyra-player="1"
        data-station={stationName}
        data-state={status}
        data-title={view?.state === "ok" ? (view.song?.title ?? "") : ""}
        data-artist={view?.state === "ok" ? (view.song?.artist ?? "") : ""}
        data-art={view?.state === "ok" ? (view.song?.art ?? "") : ""}
        data-live={view?.state === "ok" && view.live.isLive ? view.live.streamerName : ""}
        data-spotify={view?.state === "ok" ? (view.song?.spotify ?? "") : ""}
      />
    </PlayerContext>
  );
}

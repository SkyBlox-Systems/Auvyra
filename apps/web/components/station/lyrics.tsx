"use client";

import { Button, cn, Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@auvyra/ui";
import { Minus, Plus, ScrollText } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { lineAt, type TimedLine } from "@/lib/lyrics-lines";
import { usePlayer } from "./player-provider";
import { useT } from "@/components/station/i18n";

interface Answer {
  title: string;
  artist: string;
  playedAt?: number;
  /** The station's timing correction, in seconds. Negative shows the words earlier. */
  offset?: number;
  text: string | null;
  lines: TimedLine[] | null;
  instrumental: boolean;
  source: "station" | "lrclib" | null;
  serverTime?: number;
}

/**
 * The station sets the timing, measured against its own stream. Each listener can nudge it a little
 * either way, for their own player, and that's kept in their browser. (An older version kept a whole
 * delay under "auvyra-lyrics-delay"; that is deliberately no longer read.)
 */
const ADJUST_KEY = "auvyra-lyrics-adjust";
const HIDDEN_KEY = "auvyra-lyrics-hidden";
const STEP_S = 0.5;

function readNumber(key: string, fallback: number): number {
  try {
    const saved = Number(localStorage.getItem(key));
    return localStorage.getItem(key) !== null && Number.isFinite(saved) ? saved : fallback;
  } catch {
    return fallback;
  }
}

function remember(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage can be off. The choice then lasts until the page closes.
  }
}

// One answer per song, shared by every part of the page that shows lyrics.
const answers = new Map<string, Promise<Answer | null>>();
function fetchLyrics(key: string): Promise<Answer | null> {
  let pending = answers.get(key);
  if (!pending) {
    const sentAt = Date.now();
    pending = fetch("/api/public/lyrics", { cache: "no-store" })
      .then((response) => (response.ok ? (response.json() as Promise<Answer>) : null))
      // How far this browser's clock is from the station's, allowing for the time the answer took.
      .then((answer) => answer && { ...answer, serverTime: answer.serverTime ? answer.serverTime - (sentAt + Date.now()) / 2 : 0 })
      .catch(() => null);
    answers.set(key, pending);
    if (answers.size > 20) answers.delete(answers.keys().next().value!);
  }
  return pending;
}

/** The words for the song on air, once the station has found them. Null until then, and for a song without any. */
function useSongLyrics(): Answer | null {
  const { view } = usePlayer();
  const song = view?.state === "ok" ? view.song : null;
  const key = song ? `${song.playedAt}\u0000${song.artist}\u0000${song.title}` : "";
  const [found, setFound] = useState<{ key: string; answer: Answer | null } | null>(null);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    // A moment's wait, so a burst of listeners at a song change doesn't all ask at once.
    const timer = setTimeout(() => void fetchLyrics(key).then((answer) => !cancelled && setFound({ key, answer })), Math.random() * 1200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key]);

  const answer = found?.key === key ? found.answer : null;
  // An answer about a song that has since ended is not shown.
  if (!answer || !song || answer.title !== song.title || answer.artist !== song.artist) return null;
  return answer.text || answer.instrumental ? answer : null;
}

/** Seconds into the song, by the station's clock, held back by the listener's delay. Ticks while shown. */
function useSongTime(playedAt: number, skewMs: number, delay: number, running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [running]);
  return (now + skewMs) / 1000 - playedAt - delay;
}

/** The whole song's words in a window, with the line being sung picked out when they are timed. */
function AllLyrics({ answer, current }: { answer: Answer; current: number }) {
  const t = useT();
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [current]);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="h-9 px-2.5 text-xs">
          <ScrollText aria-hidden="true" /> {t("All lyrics")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogTitle className="pr-8 font-display text-xl font-semibold tracking-tight">{answer.title}</DialogTitle>
        <DialogDescription className="text-sm text-muted">{answer.artist}</DialogDescription>
        {answer.lines ? (
          <ol ref={list} className="mt-4 grid max-h-[60vh] gap-1.5 overflow-y-auto pr-2 text-base leading-relaxed" tabIndex={0}>
            {answer.lines.map((line, index) => (
              <li key={`${line.at}-${index}`} aria-current={index === current ? "true" : undefined} className={cn(index === current ? "font-semibold text-foreground" : "text-muted", !line.text && "h-3")}>
                {line.text}
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-4 max-h-[60vh] overflow-y-auto pr-2 text-base leading-relaxed whitespace-pre-line" tabIndex={0}>
            {answer.text}
          </p>
        )}
        <Credit answer={answer} />
      </DialogContent>
    </Dialog>
  );
}

function Credit({ answer }: { answer: Answer }) {
  const t = useT();
  if (answer.source !== "lrclib") return null;
  return (
    <p className="mt-3 text-xs text-muted">
      {t("Lyrics from")}{" "}
      <a href="https://lrclib.net" target="_blank" rel="noreferrer" className="underline underline-offset-2">
        LRCLIB
      </a>
      {t(". They may not match this recording exactly.")}
    </p>
  );
}

/**
 * The words, following the song: the line being sung, large, with the one before and the next one
 * either side. Untimed words are shown as they are, to scroll through. Shows nothing for a song the
 * station has no words for.
 */
export function LiveLyrics({ className }: { className?: string }) {
  const t = useT();
  const { features } = usePlayer();
  const answer = useSongLyrics();
  const [hidden, setHidden] = useState(() => readNumber(HIDDEN_KEY, 0) === 1);
  const [adjust, setAdjust] = useState(() => readNumber(ADJUST_KEY, 0));
  const timed = Boolean(answer?.lines);
  const seconds = useSongTime(answer?.playedAt ?? 0, answer?.serverTime ?? 0, (answer?.offset ?? 0) + adjust, timed && !hidden);
  const lines = useMemo(() => answer?.lines ?? [], [answer]);
  const current = timed ? lineAt(lines, seconds) : -1;

  if (!features.lyrics || !answer) return null;

  const nudge = (change: number) => {
    const next = Math.round(Math.min(15, Math.max(-15, adjust + change)) * 10) / 10;
    setAdjust(next);
    remember(ADJUST_KEY, next === 0 ? null : String(next));
  };
  const toggle = () => {
    remember(HIDDEN_KEY, hidden ? null : "1");
    setHidden(!hidden);
  };

  return (
    <section aria-label={t("Lyrics")} className={cn("rounded-2xl border border-border bg-surface/60 p-4 text-left backdrop-blur-sm", className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-xs font-semibold tracking-[0.14em] text-muted uppercase">{t("Lyrics")}</h2>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {timed && !hidden && (
            <span className="flex items-center gap-0.5 text-xs text-muted" role="group" aria-label={t("Timing")}>
              <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={t("Show the words earlier")} onClick={() => nudge(-STEP_S)}>
                <Minus aria-hidden="true" />
              </Button>
              <span className="w-12 text-center tabular-nums" aria-live="polite">
                {adjust > 0 ? `+${adjust}` : adjust}s
              </span>
              <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={t("Show the words later")} onClick={() => nudge(STEP_S)}>
                <Plus aria-hidden="true" />
              </Button>
            </span>
          )}
          {!hidden && <AllLyrics answer={answer} current={current} />}
          <Button type="button" variant="ghost" size="sm" className="h-9 px-2.5 text-xs" aria-expanded={!hidden} onClick={toggle}>
            {hidden ? t("Show") : t("Hide")}
          </Button>
        </div>
      </div>

      {!hidden &&
        (answer.instrumental && !answer.text ? (
          <p className="mt-2 text-sm text-muted">{t("Instrumental: no words to sing along to.")}</p>
        ) : timed ? (
          // Screen readers get the whole text from "All lyrics": a line changing every few seconds would talk over the music.
          <div className="mt-2 grid gap-1 motion-safe:transition-all" aria-hidden="true">
            <p className="min-h-6 truncate text-sm text-muted">{lines[current - 1]?.text ?? ""}</p>
            <p key={current} className="min-h-9 font-display text-2xl leading-tight font-semibold tracking-tight wrap-anywhere text-foreground motion-safe:animate-[rise-in_0.35s_ease-out] sm:text-3xl">
              {current < 0 ? "♪" : lines[current]!.text || "♪"}
            </p>
            <p className="min-h-6 truncate text-base text-muted">{lines[current + 1]?.text ?? ""}</p>
          </div>
        ) : (
          <p className="mt-2 max-h-48 overflow-y-auto pr-2 text-sm leading-relaxed whitespace-pre-line text-muted" tabIndex={0}>
            {answer.text}
          </p>
        ))}
      {!hidden && timed && <p className="mt-2 text-xs text-muted">{t("Words a little early or late? Use − and + to match what you hear.")}</p>}
      {!hidden && <Credit answer={answer} />}
    </section>
  );
}

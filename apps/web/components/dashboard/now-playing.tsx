"use client";

import { Badge, Button, Card, CardContent, CardHeader, CardTitle, cn, SignalBars, Skeleton } from "@auvyra/ui";
import { CircleOff, Disc3, Plug, RefreshCw, TrendingUp, Users } from "lucide-react";
import Link from "next/link";
import { createContext, use, useCallback, useEffect, useState, type ReactNode } from "react";
import type { NowPlayingView } from "@/lib/azuracast";
import { formatDuration } from "@/lib/format";
import { EmptyState, SectionError } from "./states";

const POLL_MS = 15_000;

type Loaded = { view: NowPlayingView | null; failed: boolean; refresh: () => void };

const NowPlayingContext = createContext<Loaded>({ view: null, failed: false, refresh: () => undefined });

/** One poller shared by every card, so the overview makes a single request per interval. */
export function NowPlayingProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<NowPlayingView | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/dashboard/now-playing", { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      setView((await response.json()) as NowPlayingView);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [refresh]);

  return <NowPlayingContext value={{ view, failed, refresh }}>{children}</NowPlayingContext>;
}

function useNowSeconds() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Math.floor(Date.now() / 1000));
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  return now;
}

function Progress({ playedAt, duration }: { playedAt: number; duration: number }) {
  const now = useNowSeconds();
  if (now === null || duration <= 0) return null;
  // AzuraCast caches its elapsed value, so progress is derived from played_at.
  const elapsed = Math.min(duration, Math.max(0, now - playedAt));
  return (
    <div className="mt-4">
      <div
        role="progressbar"
        aria-label="Track progress"
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-valuenow={elapsed}
        className="h-1 overflow-hidden rounded-full bg-elevated"
      >
        <div
          className="h-full origin-left rounded-full bg-primary transition-transform duration-1000 ease-linear"
          style={{ transform: `scaleX(${elapsed / duration})` }}
        />
      </div>
      <div className="mt-1.5 flex justify-between font-mono text-xs text-muted tabular-nums">
        <span>{formatDuration(elapsed)}</span>
        <span>{formatDuration(duration)}</span>
      </div>
    </div>
  );
}

export function NowPlayingCard({ canConnect }: { canConnect: boolean }) {
  const { view, failed, refresh } = use(NowPlayingContext);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Now playing</CardTitle>
        {view?.state === "ok" && (
          <div className="flex items-center gap-2">
            {view.live.isLive && <Badge variant="primary">Live · {view.live.streamerName || "DJ"}</Badge>}
            <Badge variant={view.isOnline ? "success" : "danger"}>
              <SignalBars active={view.isOnline} className="h-2.5" />
              {view.isOnline ? "On air" : "Off air"}
            </Badge>
          </div>
        )}
      </CardHeader>
      <CardContent>
        {failed && !view ? (
          <div className="flex items-center justify-between gap-4">
            <SectionError message="Could not load now-playing data." />
            <Button variant="ghost" size="sm" onClick={refresh}>
              <RefreshCw aria-hidden="true" /> Retry
            </Button>
          </div>
        ) : !view ? (
          <div className="flex gap-4" aria-label="Loading now playing">
            <Skeleton className="size-28 shrink-0 rounded-lg" />
            <div className="flex-1">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="mt-2 h-4 w-1/3" />
              <Skeleton className="mt-10 h-1 w-full" />
            </div>
          </div>
        ) : view.state === "not_configured" ? (
          <EmptyState icon={Plug} title="AzuraCast is not connected">
            {canConnect ? (
              <>
                <Link href="/dashboard/integrations" className="text-secondary underline underline-offset-2">
                  Connect your station
                </Link>{" "}
                to see the current track, live DJ and listeners here.
              </>
            ) : (
              "The current track, live DJ and listeners appear here once your station is connected."
            )}
          </EmptyState>
        ) : view.state === "error" ? (
          <SectionError message={view.message} />
        ) : !view.song ? (
          <EmptyState icon={CircleOff} title="Nothing is playing">
            AzuraCast is connected, but this station has no current track.
          </EmptyState>
        ) : (
          <div className="flex gap-4">
            {view.song.art ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={view.song.art} alt="" className="size-28 shrink-0 rounded-lg object-cover" />
            ) : (
              <div className="grid size-28 shrink-0 place-items-center rounded-lg bg-elevated text-muted">
                <Disc3 className="size-8" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-xl font-semibold tracking-tight">{view.song.title}</p>
              <p className="truncate text-sm text-muted">{view.song.artist || "Unknown artist"}</p>
              <Progress playedAt={view.song.playedAt} duration={view.song.duration} />
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function UpNextCard() {
  const { view } = use(NowPlayingContext);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Up next</CardTitle>
      </CardHeader>
      <CardContent>
        {view?.state === "ok" && view.next ? (
          <>
            <p className="truncate font-medium">{view.next.title}</p>
            <p className="truncate text-sm text-muted">{view.next.artist || "Unknown artist"}</p>
          </>
        ) : view ? (
          <p className="text-sm text-muted">AzuraCast has not queued the next track yet.</p>
        ) : (
          <Skeleton className="h-10 w-2/3" />
        )}
      </CardContent>
    </Card>
  );
}

export function ListenerCard() {
  const { view, failed } = use(NowPlayingContext);
  return (
    <Card className="p-5">
      <p className="flex items-center gap-2 text-sm text-muted">
        <Users className="size-3.5" aria-hidden="true" /> Current listeners
      </p>
      {view?.state === "ok" ? (
        <>
          <p className="mt-2 font-display text-4xl font-semibold tracking-tight tabular-nums">{view.listeners}</p>
          <p className="mt-1 text-xs text-muted">{view.uniqueListeners} unique</p>
        </>
      ) : view || failed ? (
        <>
          <p className="mt-2 font-display text-4xl font-semibold tracking-tight text-muted">—</p>
          <p className="mt-1 text-xs text-muted">
            {view?.state === "not_configured" ? "Connect AzuraCast" : "Unavailable right now"}
          </p>
        </>
      ) : (
        <>
          <Skeleton className="mt-2 h-10 w-16" />
          <Skeleton className="mt-1 h-4 w-20" />
        </>
      )}
    </Card>
  );
}

export function PeakListenersCard({ peak }: { peak: number | null }) {
  return (
    <Card className="p-5">
      <p className="flex items-center gap-2 text-sm text-muted">
        <TrendingUp className="size-3.5" aria-hidden="true" /> Peak listeners
      </p>
      <p className={cn("mt-2 font-display text-4xl font-semibold tracking-tight tabular-nums", peak === null && "text-muted")}>{peak ?? "—"}</p>
      <p className="mt-1 text-xs text-muted">{peak === null ? "Readings start within five minutes" : "In the last 24 hours"}</p>
    </Card>
  );
}

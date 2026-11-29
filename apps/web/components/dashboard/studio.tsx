"use client";

import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Skeleton } from "@auvyra/ui";
import { CalendarClock } from "lucide-react";
import { useCallback, useEffect, useState, useTransition } from "react";
import { deleteRecordAction, setRecordStatusAction } from "@/app/dashboard/community-actions";
import { formatRelative, formatTime } from "@/lib/format";
import type { StudioFeed, StudioList, StudioShoutout } from "@/lib/studio";
import { StudioChat } from "./studio-chat";

const POLL_MS = 15_000;

const UNAVAILABLE: Record<Exclude<StudioList["state"], "ok">, string> = {
  not_configured: "Connect AzuraCast to see this.",
  no_key: "Add an AzuraCast API key to see this.",
  denied: "Your AzuraCast API key cannot read this.",
  error: "Could not reach AzuraCast just now.",
};

function TrackList({ list, empty }: { list: StudioList | undefined; empty: string }) {
  if (!list) return <Skeleton className="h-10 w-2/3" />;
  if (list.state !== "ok") return <p className="text-sm text-muted">{UNAVAILABLE[list.state]}</p>;
  if (list.items.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ol className="grid gap-2">
      {list.items.map((item) => (
        <li key={item.id} className="min-w-0">
          <p className="truncate text-sm font-medium">{item.title}</p>
          <p className="truncate text-xs text-muted">{item.artist || "Unknown artist"}</p>
        </li>
      ))}
    </ol>
  );
}

function ShoutoutRow({ shoutout, onChanged }: { shoutout: StudioShoutout; onChanged: () => void }) {
  const [pending, startTransition] = useTransition();
  const run = (action: () => Promise<{ ok: boolean }>) =>
    startTransition(async () => {
      await action();
      onChanged();
    });

  return (
    <li className="rounded-md border border-border p-3">
      <p className="text-sm wrap-anywhere whitespace-pre-line">{shoutout.message}</p>
      <p className="mt-1 text-xs text-muted">
        {shoutout.name} · {formatRelative(new Date(shoutout.createdAt))}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        {shoutout.status === "pending" ? (
          <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => run(() => setRecordStatusAction("shoutout", shoutout.id, "approved"))}>
            Approve
          </Button>
        ) : (
          <Badge variant="success">Approved</Badge>
        )}
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => run(() => setRecordStatusAction("shoutout", shoutout.id, "hidden"))}>
          Hide
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => run(() => deleteRecordAction("shoutout", shoutout.id))}>
          Delete
        </Button>
      </div>
    </li>
  );
}

/** Everything a presenter reacts to while on air, refreshed without touching the page. */
export function StudioPanels({ stacked = false }: { stacked?: boolean } = {}) {
  const [feed, setFeed] = useState<StudioFeed | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/dashboard/studio", { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      setFeed((await response.json()) as StudioFeed);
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

  return (
    <div className={stacked ? "grid grid-cols-1 gap-4" : "mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3"}>
      <div className="grid content-start gap-4">
        <Card>
          <CardHeader>
            <CardTitle>On the schedule</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {!feed ? (
              <Skeleton className="h-10 w-2/3" />
            ) : (
              <>
                <p className="flex items-center gap-2">
                  <CalendarClock className="size-4 shrink-0 text-muted" aria-hidden="true" />
                  {feed.current ? `${feed.current.name}, until ${formatTime(new Date(feed.current.endsAt), feed.timezone)}` : "No show scheduled right now"}
                </p>
                {feed.next && (
                  <p className="text-muted">
                    Next: {feed.next.name} at {formatTime(new Date(feed.next.startsAt), feed.timezone)}
                  </p>
                )}
              </>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Coming up in the queue</CardTitle>
          </CardHeader>
          <CardContent>
            <TrackList list={feed?.queue} empty="The queue is empty." />
          </CardContent>
        </Card>
      </div>
      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Song requests</CardTitle>
        </CardHeader>
        <CardContent>
          <TrackList list={feed?.requests} empty="No requests are waiting." />
        </CardContent>
      </Card>
      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Shoutouts</CardTitle>
        </CardHeader>
        <CardContent>
          {!feed ? (
            <Skeleton className="h-10 w-2/3" />
          ) : feed.shoutouts.length === 0 ? (
            <p className="text-sm text-muted">No shoutouts yet.</p>
          ) : (
            <ul className="grid gap-2">
              {feed.shoutouts.map((shoutout) => (
                <ShoutoutRow key={shoutout.id} shoutout={shoutout} onChanged={refresh} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <div className={stacked ? undefined : "xl:col-span-3"}>
        <StudioChat />
      </div>
      {failed && <p className={stacked ? "text-sm text-danger" : "text-sm text-danger xl:col-span-3"}>Could not refresh just now. It will try again shortly.</p>}
    </div>
  );
}

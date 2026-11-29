"use client";

import { Badge, Card, Input } from "@auvyra/ui";
import { Disc3, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { RecentSong } from "@/lib/azuracast";
import { formatDate, formatTime } from "@/lib/format";

export function RecentlyPlayedList({ songs, timezone }: { songs: RecentSong[]; timezone: string }) {
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return songs;
    return songs.filter((song) => `${song.title} ${song.artist} ${song.playlist ?? ""}`.toLowerCase().includes(needle));
  }, [songs, query]);

  return (
    <>
      <div className="relative mb-4 w-full sm:w-72">
        <Search className="absolute top-3 left-3 size-4 text-muted" aria-hidden="true" />
        <Input
          type="search"
          aria-label="Search recently played"
          placeholder="Search title, artist or playlist"
          className="pl-9"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {visible.length === 0 ? (
        <p className="text-sm text-muted">No tracks match that search.</p>
      ) : (
        <Card className="divide-y divide-border">
          {visible.map((song) => {
            const playedAt = new Date(song.playedAt * 1000);
            return (
              <div key={song.id} className="flex items-center gap-3 p-3">
                {song.art ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={song.art} alt="" loading="lazy" className="size-10 shrink-0 rounded-sm object-cover" />
                ) : (
                  <span className="grid size-10 shrink-0 place-items-center rounded-sm bg-elevated text-muted">
                    <Disc3 className="size-4" aria-hidden="true" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{song.title}</p>
                  <p className="truncate text-xs text-muted">{[song.artist, song.playlist].filter(Boolean).join(" · ") || "Unknown artist"}</p>
                </div>
                {song.isRequest && <Badge variant="primary">Request</Badge>}
                {song.streamer && <Badge>{song.streamer}</Badge>}
                <time dateTime={playedAt.toISOString()} className="shrink-0 text-right text-xs text-muted tabular-nums">
                  {formatTime(playedAt, timezone)}
                  <span className="block">{formatDate(playedAt, timezone)}</span>
                </time>
              </div>
            );
          })}
        </Card>
      )}
    </>
  );
}

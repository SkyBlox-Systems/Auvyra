"use client";

import { Button, cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@auvyra/ui";
import { Heart, Search } from "lucide-react";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { likeTrackAction } from "@/app/(station)/listener-actions";
import type { LikeState } from "@/lib/listener-features";
import { useT } from "./i18n";
import { usePlayer } from "./player-provider";
import { ShareButton } from "./share-button";

const LIKE_EVENT = "auvyra:like";

const SERVICES = [
  { label: "Spotify", url: (query: string) => `https://open.spotify.com/search/${query}` },
  { label: "Apple Music", url: (query: string) => `https://music.apple.com/search?term=${query}` },
  { label: "YouTube", url: (query: string) => `https://www.youtube.com/results?search_query=${query}` },
];

/** The player bar and the main controls both show this, so a like updates both. */
export function LikeButton({ track, className }: { track: string; className?: string }) {
  const [state, setState] = useState<LikeState | null>(null);
  const [pending, startTransition] = useTransition();
  const t = useT();

  useEffect(() => {
    let current = true;
    void fetch("/api/public/likes", { cache: "no-store" })
      .then((response) => (response.ok ? (response.json() as Promise<LikeState>) : null))
      .then((likes) => {
        if (current) setState(likes);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [track]);

  useEffect(() => {
    const sync = (event: Event) => setState((event as CustomEvent<LikeState>).detail);
    window.addEventListener(LIKE_EVENT, sync);
    return () => window.removeEventListener(LIKE_EVENT, sync);
  }, []);

  if (!state?.available) return null;

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={pending || state.liked}
      aria-pressed={state.liked}
      aria-label={state.liked ? t("You like this track, {count} likes", { count: state.count }) : t("Like this track, {count} likes", { count: state.count })}
      onClick={() =>
        startTransition(async () => {
          const liked = await likeTrackAction();
          window.dispatchEvent(new CustomEvent<LikeState>(LIKE_EVENT, { detail: liked }));
        })
      }
      className={cn("disabled:opacity-100", className)}
    >
      <Heart aria-hidden="true" className={state.liked ? "fill-primary text-primary" : undefined} />
      <span className="tabular-nums">{state.count}</span>
    </Button>
  );
}

/** The song on each service. Spotify goes straight to the track when the station found it there. */
function ServiceLinks({ query, spotify }: { query: string; spotify?: string }) {
  return (
    <DropdownMenuContent>
      {SERVICES.map((service) => (
        <DropdownMenuItem key={service.label} asChild>
          <a href={service.label === "Spotify" && spotify ? spotify : service.url(query)} target="_blank" rel="noopener noreferrer">
            {service.label}
          </a>
        </DropdownMenuItem>
      ))}
    </DropdownMenuContent>
  );
}

const searchQuery = (artist: string, title: string) => encodeURIComponent(`${artist} ${title}`.trim());

/** The same search links, small enough for a row in a list of tracks. */
export function FindSong({ artist, title }: { artist: string; title: string }) {
  const { features } = usePlayer();
  const t = useT();
  if (!features.trackLinks) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0" aria-label={t("Find {title}", { title })} title={t("Find {title}", { title })}>
          <Search aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <ServiceLinks query={searchQuery(artist, title)} />
    </DropdownMenu>
  );
}

/**
 * Anything showing a song (its art, a row in a list) as a button that opens the same menu of music
 * services. Without the feature, or without a title, it's just the picture or row.
 */
export function SongMenu({ artist, title, spotify, picture = false, className, children }: { artist: string; title: string; spotify?: string; picture?: boolean; className?: string; children: ReactNode }) {
  const { features } = usePlayer();
  const t = useT();
  if (!features.trackLinks || !title) return <div className={className}>{children}</div>;
  const action = t("Find on Spotify, Apple Music or YouTube");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={picture ? `${artist ? t("{title} by {artist}", { title, artist }) : title}. ${action}` : undefined} title={action} className={cn("cursor-pointer text-left", className)}>
          {children}
          {!picture && <span className="sr-only">. {action}</span>}
        </button>
      </DropdownMenuTrigger>
      <ServiceLinks query={searchQuery(artist, title)} spotify={spotify} />
    </DropdownMenu>
  );
}

/** What a listener can do with the track on air. Each one is a feature a station can turn off. */
export function TrackActions() {
  const { view, features } = usePlayer();
  const t = useT();
  const song = view?.state === "ok" ? view.song : null;
  if (!song) return null;

  return (
    <div className="flex flex-wrap items-center gap-1">
      {features.likes && <LikeButton track={`${song.artist} ${song.title}`} />}
      {features.trackLinks && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="sm" className="h-10 px-3">
              <Search aria-hidden="true" /> {t("Find this song")}
            </Button>
          </DropdownMenuTrigger>
          <ServiceLinks query={searchQuery(song.artist, song.title)} spotify={song.spotify} />
        </DropdownMenu>
      )}
      {features.shareTrack && <ShareButton title={song.artist ? t("{title} by {artist}", { title: song.title, artist: song.artist }) : song.title} />}
    </div>
  );
}

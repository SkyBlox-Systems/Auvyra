"use client";

import { AudioBars } from "./audio-bars";
import { Artwork, PlayToggle, VolumeControl } from "./player-controls";
import { usePlayer } from "./player-provider";

export function EmbedPlayer({ name }: { name: string }) {
  const { view, error } = usePlayer();
  const song = view?.state === "ok" ? view.song : null;

  return (
    <div className="relative flex items-center gap-3 overflow-hidden p-3">
      <AudioBars className="absolute inset-0 opacity-20" />
      <PlayToggle className="relative shrink-0" />
      <Artwork art={song?.art} className="relative size-12 shrink-0" />
      <div className="relative min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{song?.title ?? name}</p>
        <p className="truncate text-xs text-muted">{error ?? (song?.artist || name)}</p>
      </div>
      <VolumeControl className="relative hidden sm:flex" />
    </div>
  );
}

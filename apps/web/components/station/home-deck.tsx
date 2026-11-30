"use client";

import { cn, LogoMark } from "@auvyra/ui";
import { Headphones, Mic2 } from "lucide-react";
import { AudioBars } from "./audio-bars";
import { Artwork, LiveStatus, PlayToggle, Progress, useDeckMarker, VolumeControl } from "./player-controls";
import { useT } from "./i18n";
import { usePlayer } from "./player-provider";
import { LiveLyrics } from "./lyrics";
import { SongMenu, TrackActions } from "./track-actions";

export interface DeckHost {
  name: string;
  imageUrl: string | null;
}

/** Who is on air, as a card at the side of the band. */
function OnAirHost({ scheduled }: { scheduled: DeckHost | null }) {
  const { view } = usePlayer();
  const t = useT();
  if (view?.state !== "ok") return null;

  const live = view.live.isLive;
  const host = view.live.host;
  const name = live ? host?.name || view.live.streamerName || t("Live DJ") : (scheduled?.name ?? (view.isOnline ? t("Non-stop music") : t("Off air")));
  // While live, only the picture of whoever is actually live: a scheduled host's photo could be the
  // wrong face on someone else's set.
  const imageUrl = live ? host?.imageUrl : scheduled?.imageUrl;
  const page = live && host?.slug ? `/presenters/${host.slug}` : null;

  return (
    <div className="deck-host flex min-w-0 items-center gap-4 rounded-2xl border border-border bg-background/40 p-4 backdrop-blur-md lg:w-64 lg:flex-col lg:p-6 lg:text-center">
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt="" className="size-16 shrink-0 rounded-full object-cover ring-2 ring-primary/60 ring-offset-2 ring-offset-background lg:size-24" />
      ) : (
        <span className="grid size-16 shrink-0 place-items-center rounded-full bg-elevated text-muted ring-2 ring-primary/60 ring-offset-2 ring-offset-background lg:size-24">
          <Mic2 className="size-7 lg:size-9" aria-hidden="true" />
        </span>
      )}
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-xs font-medium tracking-[0.12em] text-muted uppercase lg:justify-center">
          {live && <span className="animate-pulse-dot size-1.5 rounded-full bg-secondary" />}
          {live ? t("Live now") : t("On air")}
        </p>
        <p className="mt-1 line-clamp-2 font-display text-xl font-semibold tracking-tight wrap-anywhere text-secondary sm:text-2xl">
          {page ? (
            <a href={page} className="underline-offset-4 hover:underline">
              {name}
            </a>
          ) : (
            name
          )}
        </p>
      </div>
    </div>
  );
}

/** The song, large, with the controls under it. */
function CurrentTrack() {
  const { view, status } = usePlayer();
  const t = useT();
  const { ref, marker } = useDeckMarker();

  if (view?.state !== "ok") {
    return <p className="text-lg text-muted">{t("The live stream is not available right now. Check back soon.")}</p>;
  }

  return (
    <>
      <p className="flex items-center justify-center gap-2 text-xs font-semibold tracking-[0.14em] text-secondary uppercase lg:justify-start">
        <span className={cn("size-2 rounded-full bg-primary", status === "playing" && "animate-pulse-dot")} />
        {view.live.isLive ? t("Live now") : t("Now playing")}
      </p>
      <p className="mt-3 line-clamp-2 font-display text-[clamp(1.875rem,4.5vw,3.5rem)] leading-[1.05] font-semibold tracking-tight wrap-anywhere">
        {view.song?.title ?? (view.hasTrackInfo ? t("Nothing playing right now") : t("Live stream"))}
      </p>
      <p className="mt-2 truncate text-lg text-foreground/80 sm:text-xl">{view.hasTrackInfo ? view.song?.artist : t("Track details are not available right now.")}</p>
      {view.song && <Progress playedAt={view.song.playedAt} duration={view.song.duration} className="mx-auto mt-5 max-w-xl lg:mx-0" />}
      <div ref={ref} {...marker} className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-3 lg:justify-start">
        <PlayToggle size="large" labelled className="deck-play" />
        <LiveStatus />
        <VolumeControl className="hidden sm:flex" />
        {view.listeners !== null && (
          <p className="flex items-center gap-1.5 text-sm text-muted tabular-nums">
            <Headphones className="size-4" aria-hidden="true" /> {t("{count} listening now", { count: view.listeners })}
          </p>
        )}
        <TrackActions />
      </div>
      <LiveLyrics className="mx-auto mt-6 max-w-xl lg:mx-0" />
    </>
  );
}

/** The band across the top of the homepage: the track, the station, and who is on air. */
export function HomeDeck({ name, logoUrl, host, options }: { name: string; logoUrl: string | null; host: DeckHost | null; options: { bars: boolean; artwork: boolean; host: boolean } }) {
  const { view, status } = usePlayer();
  const t = useT();
  const art = view?.state === "ok" ? view.song?.art : null;

  return (
    <section aria-label={t("Now playing")} data-builder-id="hero" data-builder-label="Top band" className="relative overflow-hidden border-b border-border">
      {art && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={art} alt="" className="absolute inset-0 size-full scale-125 object-cover opacity-30 blur-3xl saturate-150" />
      )}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(80% 120% at 15% 0%, color-mix(in srgb, var(--primary) 26%, transparent), transparent), linear-gradient(to bottom, transparent 40%, var(--background))",
        }}
      />
      {options.bars && (
        <AudioBars className={cn("absolute inset-x-0 bottom-0 h-2/3 transition-opacity duration-700 mask-t-from-0% mask-t-to-90%", status === "playing" ? "opacity-25" : "opacity-10")} />
      )}
      <div className="animate-rise-in relative mx-auto grid site-width grid-cols-1 items-center gap-8 px-4 py-10 sm:px-8 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:gap-12 lg:py-16">
        {options.artwork && (
          <div className="deck-art mx-auto lg:mx-0">
            <SongMenu
              artist={view?.state === "ok" ? (view.song?.artist ?? "") : ""}
              title={view?.state === "ok" ? (view.song?.title ?? "") : ""}
              spotify={view?.state === "ok" ? view.song?.spotify : undefined}
              picture
              className="block rounded-2xl transition-transform hover:scale-[1.02]"
            >
              <Artwork art={art} className="size-44 rounded-2xl shadow-2xl ring-1 shadow-black/60 ring-white/10 sm:size-56 lg:size-64" />
            </SongMenu>
          </div>
        )}
        <div className="min-w-0 text-center lg:text-left">
          <h1 className={cn("mb-5 flex items-center justify-center gap-2.5 lg:justify-start", !logoUrl && "font-display text-lg font-semibold tracking-tight wrap-anywhere")}>
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoUrl} alt={name} className="h-12 w-auto max-w-48 object-contain" />
            ) : (
              <>
                <LogoMark className="size-7 shrink-0" />
                {name}
              </>
            )}
          </h1>
          <CurrentTrack />
        </div>
        {options.host && <OnAirHost scheduled={host} />}
      </div>
    </section>
  );
}

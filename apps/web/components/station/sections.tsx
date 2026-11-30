import { Badge, cn } from "@auvyra/ui";
import type { PlayedArtist, PlayedTrack, TopTrack } from "@auvyra/database";
import { Disc3, Heart, Mic2, Newspaper, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { RecentSong } from "@/lib/azuracast";
import { formatDate, formatTime } from "@/lib/format";
import type { PostSummary, ScheduledShow } from "@/lib/public-site";
import { AudioBars } from "./audio-bars";
import { LocalTime } from "./community";
import { FoldList } from "./fold-list";
import { FindSong, SongMenu } from "./track-actions";
import { getI18n, getT } from "@/lib/i18n/server";

/** The band at the top of every inner page. Its bars keep moving with the music. */
export async function PageHero({ eyebrow, title, description, children }: { eyebrow?: string; title: string; description?: string | null; children?: ReactNode }) {
  const t = await getT();
  return (
    <section className="relative overflow-hidden border-b border-border">
      <div
        className="absolute inset-0"
        style={{ backgroundImage: "radial-gradient(60% 130% at 20% 0%, color-mix(in srgb, var(--primary) 24%, transparent), transparent)" }}
      />
      <AudioBars className="absolute inset-x-0 bottom-0 h-full opacity-15 mask-t-from-0% mask-t-to-75%" />
      <div className="animate-rise-in relative mx-auto site-width px-4 py-10 sm:px-8 sm:py-14">
        {eyebrow && <p className="mb-2 text-xs font-medium tracking-[0.12em] text-secondary uppercase">{eyebrow}</p>}
        <h1 className="font-display text-4xl font-semibold tracking-tight wrap-anywhere sm:text-6xl">{t(title)}</h1>
        {description && <p className="mt-3 max-w-2xl text-lg text-muted">{t(description)}</p>}
        {children}
      </div>
    </section>
  );
}

export function PageBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mx-auto site-width px-4 py-8 sm:px-8 sm:py-10", className)}>{children}</div>;
}

/** A section heading trailing into a dashed rule, used down every page. */
export async function RailSection({
  title,
  icon: Icon,
  href,
  linkLabel,
  children,
}: {
  title: string;
  icon: LucideIcon;
  href?: string;
  linkLabel?: string;
  children: ReactNode;
}) {
  const t = await getT();
  return (
    <section>
      <div className="rail-heading mb-4 flex items-center gap-3">
        <Icon className="size-4 shrink-0 text-secondary" aria-hidden="true" />
        <h2 className="rail-title font-display text-sm font-semibold tracking-[0.12em] text-foreground uppercase">{t(title)}</h2>
        <span className="rail-rule h-px min-w-4 flex-1 border-t border-dashed border-primary/40" />
        {href && (
          <Link href={href} className="shrink-0 text-xs text-muted underline-offset-4 hover:text-foreground hover:underline">
            {linkLabel && t(linkLabel)}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

export async function EmptyNote({ children }: { children: ReactNode }) {
  const t = await getT();
  // Plain text is the page's own wording, so it's translated. Anything else is shown as it is.
  return <p className="text-muted">{typeof children === "string" ? t(children) : children}</p>;
}

function ShowAvatar({ url }: { url: string | null }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" loading="lazy" className="size-12 shrink-0 rounded-full object-cover" />
  ) : (
    <span className="grid size-12 shrink-0 place-items-center rounded-full bg-elevated text-muted">
      <Mic2 className="size-5" aria-hidden="true" />
    </span>
  );
}

function ShowName({ show, className }: { show: ScheduledShow; className: string }) {
  if (!show.slug) return <p className={className}>{show.name}</p>;
  return (
    <p className={className}>
      <Link href={`/shows/${show.slug}`} className="transition-colors hover:text-secondary">
        {show.name}
      </Link>
    </p>
  );
}

/** The now, next and later row. */
export async function OnAirStrip({ current, upcoming, timezone }: { current: ScheduledShow | null; upcoming: ScheduledShow[]; timezone: string }) {
  const { t, language } = await getI18n();
  const shows = [
    ...(current ? [{ label: "Current show", show: current }] : []),
    ...upcoming.map((show, index) => ({ label: index === 0 ? "Up next" : "Later", show })),
  ].slice(0, 3);

  return (
    <ul className="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-3">
      {shows.map(({ label, show }) => (
        <li
          key={`${show.showId}-${show.date}`}
          className={cn("site-card flex items-center gap-3 rounded-lg border bg-surface p-3", show === current ? "border-primary shadow-[0_0_12px_-4px_var(--primary)]" : "border-border")}
        >
          <ShowAvatar url={show.presenterPhotoUrl ?? show.artworkUrl} />
          <div className="min-w-0">
            <p className="text-xs font-medium tracking-[0.12em] text-muted uppercase">{t(label)}</p>
            <ShowName show={show} className="truncate font-display text-sm font-semibold" />
            <p className="truncate text-xs text-muted tabular-nums">
              {show === current ? t("Until {time}", { time: formatTime(show.endsAt, timezone, language) }) : `${formatDate(show.startsAt, timezone, language)}, ${formatTime(show.startsAt, timezone, language)}`}
              <LocalTime iso={(show === current ? show.endsAt : show.startsAt).toISOString()} timezone={timezone} />
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export async function ComingUpList({ shows, timezone }: { shows: ScheduledShow[]; timezone: string }) {
  const { t, language } = await getI18n();
  return (
    <ol aria-label={t("Later this week")} className="grid grid-cols-1 gap-2">
      {shows.map((show) => (
        <li key={`${show.showId}-${show.date}`} className="flex items-center overflow-hidden site-card rounded-lg border border-border bg-surface">
          {show.artworkUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={show.artworkUrl} alt="" loading="lazy" className="size-16 shrink-0 object-cover" />
          )}
          <div className="min-w-0 flex-1 px-3 py-2">
            <ShowName show={show} className="truncate font-display text-sm font-semibold" />
            <p className="truncate text-xs text-muted tabular-nums">
              {formatDate(show.startsAt, timezone, language)}, {formatTime(show.startsAt, timezone, language)}
              <LocalTime iso={show.startsAt.toISOString()} timezone={timezone} />
              {show.presenterNames && ` · ${show.presenterNames}`}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function SongArt({ art, className }: { art: string | null; className: string }) {
  return art ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={art} alt="" loading="lazy" className={cn("shrink-0 object-cover", className)} />
  ) : (
    <span className={cn("grid shrink-0 place-items-center bg-elevated text-muted", className)}>
      <Disc3 className="size-5" aria-hidden="true" />
    </span>
  );
}

export async function SongRail({ songs }: { songs: RecentSong[] }) {
  const t = await getT();
  return (
    <FoldList
      label={t("Recently played tracks")}
      className="grid grid-cols-1 gap-0.5"
      items={songs.map((song) => ({
        key: song.id,
        node: (
          <SongMenu artist={song.artist} title={song.title} className="flex w-full items-center gap-3 rounded-lg p-1.5 transition-colors hover:bg-surface">
            <SongArt art={song.art} className="size-12 rounded-md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{song.title}</span>
              <span className="block truncate text-xs text-muted">{song.artist || t("Unknown artist")}</span>
            </span>
          </SongMenu>
        ),
      }))}
    />
  );
}

/** A played track, from AzuraCast's short history or Auvyra's own log. */
export type ListedSong = Pick<RecentSong, "title" | "artist" | "art" | "playedAt"> & { id: string | number };

export async function SongGrid({ songs, timezone }: { songs: ListedSong[]; timezone: string }) {
  const { language } = await getI18n();
  return (
    <ol className="grid grid-cols-1 gap-2 md:grid-cols-2">
      {songs.map((song) => {
        const playedAt = new Date(song.playedAt * 1000);
        return (
          <li key={song.id} className="flex h-20 items-center overflow-hidden site-card rounded-lg border border-border bg-surface transition-colors hover:border-primary/60">
            <SongArt art={song.art} className="size-20" />
            <span className="min-w-0 flex-1 px-4">
              <span className="block truncate font-medium">{song.title}</span>
              <span className="block truncate text-sm text-muted">{song.artist}</span>
            </span>
            <time dateTime={playedAt.toISOString()} className="shrink-0 pr-1 text-xs text-muted tabular-nums">
              {formatTime(playedAt, timezone, language)}
            </time>
            <span className="pr-2">
              <FindSong artist={song.artist} title={song.title} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** A chart of what listeners like. `compact` is the sidebar version. */
export function TopTrackList({ tracks, compact = false }: { tracks: TopTrack[]; compact?: boolean }) {
  return (
    <ol className={compact ? "grid gap-1.5" : "grid grid-cols-1 gap-2 md:grid-cols-2"}>
      {tracks.map((track, index) => (
        <li key={track.trackKey} className={cn("flex items-center gap-3 overflow-hidden site-card rounded-lg border border-border bg-surface pr-3", compact ? "h-12" : "h-16")}>
          <SongArt art={track.art} className={compact ? "size-12" : "size-16"} />
          <span className="w-5 shrink-0 text-center font-display font-semibold text-secondary tabular-nums">{index + 1}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{track.title}</span>
            <span className="block truncate text-xs text-muted">{track.artist}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-xs text-muted tabular-nums">
            <Heart className="size-3.5" aria-hidden="true" /> {track.likes}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The song log's chart. Numbers come from Auvyra's own count of what went out. */
export async function PlayedTrackList({ tracks }: { tracks: PlayedTrack[] }) {
  const t = await getT();
  return (
    <ol className="grid grid-cols-1 gap-2 md:grid-cols-2">
      {tracks.map((track, index) => (
        <li key={track.trackKey} className="site-card flex h-16 items-center gap-3 overflow-hidden rounded-lg border border-border bg-surface pr-2">
          <SongArt art={track.art} className="size-16" />
          <span className="w-6 shrink-0 text-center font-display font-semibold text-secondary tabular-nums">{index + 1}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{track.title}</span>
            <span className="block truncate text-xs text-muted">{track.artist}</span>
          </span>
          <span className="shrink-0 text-xs text-muted tabular-nums">
            {track.plays === 1 ? t("1 play") : t("{count} plays", { count: track.plays })}
          </span>
          <FindSong artist={track.artist} title={track.title} />
        </li>
      ))}
    </ol>
  );
}

export async function ArtistList({ artists }: { artists: PlayedArtist[] }) {
  const t = await getT();
  return (
    <ol className="grid grid-cols-1 gap-2 md:grid-cols-2">
      {artists.map((artist, index) => (
        <li key={artist.artist} className="site-card flex h-12 items-center gap-3 rounded-lg border border-border bg-surface px-3">
          <span className="w-6 shrink-0 text-center font-display font-semibold text-secondary tabular-nums">{index + 1}</span>
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{artist.artist}</span>
          <span className="shrink-0 text-xs text-muted tabular-nums">
            {artist.plays === 1 ? t("1 play") : t("{count} plays", { count: artist.plays })}
          </span>
        </li>
      ))}
    </ol>
  );
}

function PostImage({ url, className }: { url?: string | null; className?: string }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" loading="lazy" className={cn("object-cover", className)} />
  ) : (
    <span className={cn("grid place-items-center bg-elevated text-muted", className)}>
      <Newspaper className="size-6" aria-hidden="true" />
    </span>
  );
}

const ZOOM_ON_HOVER = "transition-transform duration-500 group-hover:scale-105";
const LIFT_ON_HOVER = "transition-[border-color,translate] duration-200 hover:-translate-y-0.5 hover:border-primary/60";

/** The homepage's post layout: three image cards, then the rest as compact rows. */
export function PostMosaic({ posts }: { posts: PostSummary[] }) {
  const title = "font-display font-semibold tracking-tight transition-colors group-hover:text-secondary";
  // Fewer than three cards fill the row, so they need a wider shape to stay short.
  const shape = posts.length < 3 ? "aspect-[3/1]" : "aspect-video";
  return (
    <div className="grid gap-3">
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-3">
        {posts.slice(0, 3).map((post) => (
          <li key={post.id}>
            <Link href={post.href} className={cn("group block h-full overflow-hidden site-card rounded-lg border border-border bg-surface", LIFT_ON_HOVER)}>
              <div className="overflow-hidden">
                <PostImage url={post.imageUrl} className={cn("w-full", shape, ZOOM_ON_HOVER)} />
              </div>
              <div className="p-3.5">
                {post.category && <p className="mb-1 text-xs font-medium text-secondary">{post.category}</p>}
                <h3 className={cn("line-clamp-2 text-base leading-snug", title)}>{post.title}</h3>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {posts.length > 3 && (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {posts.slice(3).map((post) => (
            <li key={post.id}>
              <Link href={post.href} className="group flex h-14 items-center overflow-hidden rounded-md border border-border bg-surface transition-colors hover:border-primary/60">
                <PostImage url={post.imageUrl} className="h-full w-20 shrink-0" />
                <h3 className={cn("line-clamp-2 min-w-0 flex-1 px-3 text-sm leading-snug", title)}>{post.title}</h3>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

async function PostDate({ date, timezone }: { date: Date | null; timezone: string }) {
  const { language } = await getI18n();
  return date ? (
    <time dateTime={date.toISOString()} className="mt-2 block text-xs text-muted">
      {formatDate(date, timezone, language)}
    </time>
  ) : null;
}

export function LeadStory({ post, timezone }: { post: PostSummary; timezone: string }) {
  return (
    <Link href={post.href} className={cn("group mb-4 grid overflow-hidden rounded-xl border border-border bg-surface md:grid-cols-[3fr_2fr]", LIFT_ON_HOVER)}>
      <div className="overflow-hidden">
        <PostImage url={post.imageUrl} className={cn("aspect-video size-full", ZOOM_ON_HOVER)} />
      </div>
      <div className="flex flex-col justify-center p-5 sm:p-8">
        {post.category && <Badge className="mb-3 w-fit">{post.category}</Badge>}
        <h2 className="font-display text-2xl font-semibold tracking-tight transition-colors group-hover:text-secondary sm:text-3xl">{post.title}</h2>
        {post.summary && <p className="mt-2 line-clamp-3 text-muted">{post.summary}</p>}
        <PostDate date={post.publishedAt} timezone={timezone} />
      </div>
    </Link>
  );
}

export function PostCards({ posts, timezone }: { posts: PostSummary[]; timezone: string }) {
  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {posts.map((post) => (
        <li key={post.id}>
          <Link href={post.href} className={cn("group flex h-full flex-col overflow-hidden site-card rounded-lg border border-border bg-surface", LIFT_ON_HOVER)}>
            <div className="relative overflow-hidden">
              <PostImage url={post.imageUrl} className={cn("aspect-video w-full", ZOOM_ON_HOVER)} />
              {post.category && <Badge className="absolute top-2 left-2">{post.category}</Badge>}
            </div>
            <div className="p-4">
              <h3 className="font-semibold tracking-tight transition-colors group-hover:text-secondary">{post.title}</h3>
              {post.summary && <p className="mt-1 line-clamp-2 text-sm text-muted">{post.summary}</p>}
              <PostDate date={post.publishedAt} timezone={timezone} />
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function PresenterGrid({ presenters }: { presenters: { id: string; slug: string; name: string; photoUrl: string | null }[] }) {
  return (
    <ul className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-6">
      {presenters.map((presenter) => (
        <li key={presenter.id}>
          <Link href={`/presenters/${presenter.slug}`} className="group block text-center">
            {presenter.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={presenter.photoUrl} alt="" loading="lazy" className="mx-auto aspect-square w-full max-w-36 rounded-full object-cover" />
            ) : (
              <span className="mx-auto grid aspect-square w-full max-w-36 place-items-center rounded-full bg-elevated text-muted">
                <Mic2 className="size-8" aria-hidden="true" />
              </span>
            )}
            <p className="mt-3 font-medium transition-colors group-hover:text-secondary">{presenter.name}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export async function PresenterCards({ presenters, onAirIds = [] }: { presenters: { id: string; slug: string; name: string; bio: string; photoUrl: string | null }[]; onAirIds?: string[] }) {
  const t = await getT();
  return (
    <ul className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 lg:grid-cols-4">
      {presenters.map((presenter) => (
        <li key={presenter.id}>
          <Link href={`/presenters/${presenter.slug}`} className={cn("group flex h-full flex-col overflow-hidden site-card rounded-lg border border-border bg-surface", LIFT_ON_HOVER)}>
            <div className="relative overflow-hidden">
              {onAirIds.includes(presenter.id) && (
                <Badge variant="primary" className="absolute top-2 left-2 z-10">
                  {t("On air now")}
                </Badge>
              )}
              {presenter.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={presenter.photoUrl} alt="" loading="lazy" className={cn("aspect-square w-full object-cover", ZOOM_ON_HOVER)} />
              ) : (
                <span className="grid aspect-square w-full place-items-center bg-elevated text-muted">
                  <Mic2 className="size-10" aria-hidden="true" />
                </span>
              )}
            </div>
            <div className="p-4">
              <h2 className="font-display text-lg font-semibold tracking-tight transition-colors group-hover:text-secondary">{presenter.name}</h2>
              {presenter.bio && <p className="mt-1 line-clamp-2 text-sm text-muted">{presenter.bio}</p>}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

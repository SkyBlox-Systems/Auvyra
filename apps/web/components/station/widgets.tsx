import { Badge, Button, Card, cn, Input } from "@auvyra/ui";
import { CalendarDays, Clock3, Flame, Headphones, Heart, History, Mail, MessageCircleHeart, MessagesSquare, Mic2, Newspaper, PenLine, Radio, Ticket, Trophy, Vote } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { expandShows, type StationRecord } from "@auvyra/database";
import { getPodcasts, getPublicRecentSongs } from "@/lib/azuracast";
import { formatDate, formatRelative, formatTime } from "@/lib/format";
import { listenerId } from "@/lib/listener-features";
import { getOnAir, getPublicSite, toPost, withShowDetails } from "@/lib/public-site";
import { competitionData, eventData, pollResults, shoutoutData } from "@/lib/services/community";
import { mostRead } from "@/lib/services/views";
import type { WidgetKind } from "@/lib/site-config";
import { Countdown, NewsletterForm, PollCard, ShoutoutForm } from "./community";
import { ContactForm } from "./contact-form";
import { LiveChat } from "./live-chat";
import { NowPlayingCard } from "./player-controls";
import { EmptyNote, PostMosaic, PresenterGrid, RailSection, SongRail, TopTrackList } from "./sections";
import { getI18n, getT } from "@/lib/i18n/server";

export async function EventCard({ record, timezone }: { record: StationRecord; timezone: string }) {
  const { language } = await getI18n();
  const event = eventData(record);
  if (!event) return null;
  const starts = new Date(event.startsAt);
  return (
    <Link href={`/events/${record.value}`} className="site-card group flex items-stretch overflow-hidden rounded-lg border border-border bg-surface transition-colors hover:border-primary/60">
      <span className="grid w-16 shrink-0 place-items-center bg-primary/15 py-2 text-center">
        <span>
          <span className="block text-xs tracking-wide text-secondary uppercase">{new Intl.DateTimeFormat(language, { month: "short", timeZone: timezone }).format(starts)}</span>
          <span className="block font-display text-2xl leading-tight font-semibold tabular-nums">{new Intl.DateTimeFormat(language, { day: "numeric", timeZone: timezone }).format(starts)}</span>
        </span>
      </span>
      <span className="min-w-0 flex-1 p-3">
        <span className="block truncate font-medium transition-colors group-hover:text-secondary">{event.title}</span>
        <span className="block truncate text-sm text-muted">
          {formatTime(starts, timezone, language)}
          {event.location && ` · ${event.location}`}
        </span>
      </span>
    </Link>
  );
}

export async function CompetitionCard({ record }: { record: StationRecord }) {
  const t = await getT();
  const competition = competitionData(record);
  if (!competition) return null;
  return (
    <Link href={`/competitions/${record.id}`} className="site-card group block overflow-hidden rounded-lg border border-border bg-surface transition-colors hover:border-primary/60">
      {competition.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={competition.imageUrl} alt="" loading="lazy" className="aspect-video w-full object-cover" />
      )}
      <span className="block p-3">
        <span className="flex items-center gap-2 font-medium transition-colors group-hover:text-secondary">
          <Trophy className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0 truncate">{competition.title}</span>
          {record.status === "closed" && <Badge>{t("Closed")}</Badge>}
        </span>
        {competition.prize && <span className="mt-0.5 block truncate text-sm text-muted">{t("Win: {prize}", { prize: competition.prize })}</span>}
      </span>
    </Link>
  );
}

export async function ShoutoutList({ items, timezone }: { items: StationRecord[]; timezone: string }) {
  const { language } = await getI18n();
  return (
    <ul className="grid gap-2">
      {items.flatMap((item) => {
        const shoutout = shoutoutData(item);
        if (!shoutout) return [];
        return [
          <li key={item.id} className="site-card rounded-lg border border-border bg-surface p-3">
            <p className="text-sm wrap-anywhere whitespace-pre-line">{shoutout.message}</p>
            <p className="mt-1 text-xs text-muted">
              {shoutout.name} · <time dateTime={item.createdAt.toISOString()} title={`${formatDate(item.createdAt, timezone, language)}, ${formatTime(item.createdAt, timezone, language)}`}>{formatRelative(item.createdAt, undefined, language)}</time>
            </p>
          </li>,
        ];
      })}
    </ul>
  );
}

export async function upcomingEvents(limit: number) {
  const { db, station } = await getPublicSite();
  const { items } = await db.records.list({ stationId: station.id, kind: "event", status: "published" }, { perPage: 100 });
  const now = Date.now();
  return items
    .flatMap((record) => {
      const event = eventData(record);
      const ends = event ? new Date(event.endsAt ?? event.startsAt).getTime() : 0;
      return event && ends >= now ? [{ record, startsAt: new Date(event.startsAt).getTime() }] : [];
    })
    .toSorted((a, b) => a.startsAt - b.startsAt)
    .slice(0, limit)
    .map((item) => item.record);
}

async function latestPoll() {
  const { db, station } = await getPublicSite();
  const { items } = await db.records.list({ stationId: station.id, kind: "poll", status: "open" }, { perPage: 1 });
  const [poll] = items;
  return poll ? pollResults(db, poll, await listenerId(false)) : null;
}

/** Shown only in the builder, so an empty feature can still be selected and placed. */
function Waiting({ preview, children }: { preview: boolean; children: ReactNode }) {
  return preview ? <p className="site-card rounded-lg border border-dashed border-border-strong p-4 text-center text-sm text-muted">{children}</p> : null;
}

async function TodayRow({ start, end, name, slug, timezone, presenterNames }: { start: Date; end: Date; name: string; slug: string | undefined; timezone: string; presenterNames: string }) {
  const { t, language } = await getI18n();
  const now = new Date().getTime();
  const live = start.getTime() <= now && end.getTime() > now;
  return (
    <li className={cn("site-card flex items-center gap-3 rounded-lg border bg-surface p-3", live ? "border-primary" : "border-border")}>
      <span className="w-12 shrink-0 font-display text-sm font-semibold tabular-nums">{formatTime(start, timezone, language)}</span>
      <span className="min-w-0 flex-1">
        {slug ? (
          <Link href={`/shows/${slug}`} className="block truncate font-medium hover:text-secondary">
            {name}
          </Link>
        ) : (
          <span className="block truncate font-medium">{name}</span>
        )}
        {presenterNames && <span className="block truncate text-xs text-muted">{presenterNames}</span>}
      </span>
      {live && <Badge variant="primary">{t("On air")}</Badge>}
    </li>
  );
}

/** A live feature, usable as a homepage section or a block on any page. */
export async function Widget({ kind, title }: { kind: WidgetKind; title?: string }) {
  const { t } = await getI18n();
  const { db, station, config, preview } = await getPublicSite();
  const stationId = station.id;
  const timezone = station.timezone;
  const { features } = config;

  switch (kind) {
    case "listen":
      return (
        <div className="text-center">
          <Button asChild size="lg">
            <Link href="/listen">
              <Radio aria-hidden="true" /> {t("Listen live")}
            </Link>
          </Button>
        </div>
      );
    case "now-playing":
      return <NowPlayingCard />;
    case "next-show": {
      const onAir = await getOnAir(stationId);
      const next = onAir.upcoming[0];
      if (!next) return <Waiting preview={preview}>The countdown appears once a show is on the schedule.</Waiting>;
      return (
        <RailSection title={title || "Up next"} icon={Clock3} href="/schedule" linkLabel="Full schedule">
          <div className="site-card grid gap-3 rounded-lg border border-border bg-surface p-4 text-center">
            <p className="font-display text-lg font-semibold tracking-tight">
              {next.name}
              {next.presenterNames && <span className="text-muted"> with {next.presenterNames}</span>}
            </p>
            <Countdown target={next.startsAt.toISOString()} />
          </div>
        </RailSection>
      );
    }
    case "schedule-today": {
      const now = new Date();
      const midnight = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      const shows = await db.shows.listActive(stationId);
      const presenters = await db.presenters.findByIds([...new Set(shows.flatMap((show) => show.presenterIds))]);
      const occurrences = expandShows(shows, now, midnight).filter((item) => formatDate(item.startsAt, timezone) === formatDate(now, timezone) || item.startsAt <= now);
      const today = withShowDetails(occurrences, shows, presenters);
      if (today.length === 0) return <Waiting preview={preview}>Nothing is scheduled for today.</Waiting>;
      return (
        <RailSection title={title || "Today"} icon={CalendarDays} href="/schedule" linkLabel="Full schedule">
          <ul className="grid gap-2">
            {today.map((item) => (
              <TodayRow key={`${item.showId}-${item.date}`} start={item.startsAt} end={item.endsAt} name={item.name} slug={shows.find((show) => show.id === item.showId)?.slug} timezone={timezone} presenterNames={item.presenterNames} />
            ))}
          </ul>
        </RailSection>
      );
    }
    case "requests":
      if (!features.requests) return null;
      return (
        <form action="/requests" className="mx-auto flex max-w-md gap-2">
          <Input name="q" type="search" placeholder={t("Song or artist")} aria-label={t("Search songs to request")} />
          <Button type="submit" variant="secondary">
            {t("Search")}
          </Button>
        </form>
      );
    case "recent-tracks": {
      const songs = await getPublicRecentSongs(stationId);
      return (
        <RailSection title={title || "Recently played"} icon={History} href="/recently-played" linkLabel="Full history">
          {songs.length > 0 ? <SongRail songs={songs.slice(0, 12)} /> : <EmptyNote>Tracks appear here as the station plays them.</EmptyNote>}
        </RailSection>
      );
    }
    case "top-tracks": {
      if (!features.likes) return null;
      const tracks = await db.trackLikes.top(stationId, 5);
      if (tracks.length === 0) return <Waiting preview={preview}>Top tracks appear once listeners like a song.</Waiting>;
      return (
        <RailSection title={title || "Top tracks"} icon={Heart} href="/charts" linkLabel="Full chart">
          <TopTrackList tracks={tracks} compact />
        </RailSection>
      );
    }
    case "latest-news":
    case "latest-articles": {
      const news = kind === "latest-news";
      const { items } = await db[news ? "news" : "articles"].listPublished(stationId, { perPage: 7 });
      if (items.length === 0) return <Waiting preview={preview}>Posts appear here once you publish some.</Waiting>;
      return (
        <RailSection title={title || (news ? "Latest news" : "Articles")} icon={news ? Newspaper : PenLine} href={news ? "/news" : "/articles"} linkLabel="See all">
          <PostMosaic posts={items.map((item) => toPost(news ? "/news" : "/articles", item))} />
        </RailSection>
      );
    }
    case "presenters": {
      const { items } = await db.presenters.list({ stationId, status: "active" }, { perPage: 6 });
      if (items.length === 0) return <Waiting preview={preview}>Your presenters appear here.</Waiting>;
      return (
        <RailSection title={title || "Meet the team"} icon={Mic2} href="/presenters" linkLabel="All presenters">
          <PresenterGrid presenters={items} />
        </RailSection>
      );
    }
    case "events": {
      if (!features.events) return null;
      const events = await upcomingEvents(3);
      if (events.length === 0) return <Waiting preview={preview}>Upcoming events appear here.</Waiting>;
      return (
        <RailSection title={title || "Upcoming events"} icon={Ticket} href="/events" linkLabel="All events">
          <ul className="grid gap-2">
            {events.map((record) => (
              <li key={record.id}>
                <EventCard record={record} timezone={timezone} />
              </li>
            ))}
          </ul>
        </RailSection>
      );
    }
    case "competitions": {
      if (!features.competitions) return null;
      const { items } = await db.records.list({ stationId, kind: "competition", status: "open" }, { perPage: 3 });
      if (items.length === 0) return <Waiting preview={preview}>Open competitions appear here.</Waiting>;
      return (
        <RailSection title={title || "Competitions"} icon={Trophy} href="/competitions" linkLabel="All competitions">
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-2">
            {items.map((record) => (
              <li key={record.id}>
                <CompetitionCard record={record} />
              </li>
            ))}
          </ul>
        </RailSection>
      );
    }
    case "polls": {
      if (!features.polls) return null;
      const poll = await latestPoll();
      if (!poll) return <Waiting preview={preview}>Your newest open poll appears here.</Waiting>;
      return (
        <RailSection title={title || "Have your say"} icon={Vote} href="/polls" linkLabel="All polls">
          <PollCard initial={poll} />
        </RailSection>
      );
    }
    case "podcasts": {
      if (!features.podcasts) return null;
      const podcasts = (await getPodcasts(stationId)).slice(0, 4);
      if (podcasts.length === 0) return <Waiting preview={preview}>Podcasts from AzuraCast appear here.</Waiting>;
      return (
        <RailSection title={title || "Podcasts"} icon={Headphones} href="/podcasts" linkLabel="All podcasts">
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-2">
            {podcasts.map((podcast) => (
              <li key={podcast.id}>
                <Link href={`/podcasts/${podcast.id}`} className="site-card flex items-center gap-3 overflow-hidden rounded-lg border border-border bg-surface pr-3 transition-colors hover:border-primary/60">
                  {podcast.art && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={podcast.art} alt="" loading="lazy" className="size-16 shrink-0 object-cover" />
                  )}
                  <span className="min-w-0 truncate py-2 font-medium">{podcast.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </RailSection>
      );
    }
    case "shoutout":
      if (!features.shoutouts) return null;
      return (
        <RailSection title={title || "Send a shoutout"} icon={MessageCircleHeart}>
          <Card className="p-4">
            <ShoutoutForm />
          </Card>
        </RailSection>
      );
    case "shoutout-wall": {
      if (!features.shoutoutWall) return null;
      const { items } = await db.records.list({ stationId, kind: "shoutout", status: "approved" }, { perPage: 5 });
      if (items.length === 0) return <Waiting preview={preview}>Approved shoutouts appear here.</Waiting>;
      return (
        <RailSection title={title || "Shoutouts"} icon={MessageCircleHeart} href="/shoutouts" linkLabel="See all">
          <ShoutoutList items={items} timezone={timezone} />
        </RailSection>
      );
    }
    case "contact":
      return (
        <Card className="p-4">
          <ContactForm />
        </Card>
      );
    case "newsletter":
      if (!features.newsletter) return <Waiting preview={preview}>Turn on the newsletter under Features to show this.</Waiting>;
      return (
        <RailSection title={title || "Stay in touch"} icon={Mail}>
          <Card className="p-4">
            <NewsletterForm stationName={station.name} />
          </Card>
        </RailSection>
      );
    case "chat":
      if (!features.chat) return <Waiting preview={preview}>Turn on Live chat under Features to show this.</Waiting>;
      return (
        <RailSection title={title || "Live chat"} icon={MessagesSquare}>
          <LiveChat />
        </RailSection>
      );
    case "most-read": {
      const items = await mostRead(db, stationId, { days: 7, limit: 5 });
      if (items.length === 0) return <Waiting preview={preview}>The stories people read most appear here.</Waiting>;
      return (
        <RailSection title={title || "Most read"} icon={Flame}>
          <ol className="grid gap-2">
            {items.map((item, index) => (
              <li key={item.id}>
                <Link href={`/${item.kind}/${item.slug}`} className="site-card group flex items-center gap-3 rounded-lg border border-border bg-surface p-3 transition-colors hover:border-primary/60">
                  <span className="font-display text-2xl font-semibold text-primary tabular-nums">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-medium transition-colors group-hover:text-secondary">{item.title}</span>
                </Link>
              </li>
            ))}
          </ol>
        </RailSection>
      );
    }
  }
}

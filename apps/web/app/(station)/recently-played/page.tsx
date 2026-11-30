import { Button, Input } from "@auvyra/ui";
import { CalendarDays, Search } from "lucide-react";
import { DateTime } from "luxon";
import Link from "next/link";
import { Pager } from "@/components/dashboard/ui";
import { PageBlocks } from "@/components/station/blocks";
import { NowPlayingChip } from "@/components/station/player-controls";
import { EmptyNote, PageBody, PageHero, RailSection, SongGrid, type ListedSong } from "@/components/station/sections";
import { getPublicRecentSongs } from "@/lib/azuracast";
import { formatDate } from "@/lib/format";
import { getPublicSite, pageMetadata, queryText, sitePage, type SearchParams } from "@/lib/public-site";
import { getT } from "@/lib/i18n/server";

export const generateMetadata = pageMetadata("recently-played", "Recently Played");

const PER_PAGE = 48;

export default async function PublicRecentlyPlayedPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const t = await getT();
  const { db, station, config } = await getPublicSite();
  const settings = sitePage(config, "recently-played");
  const params = await searchParams;
  const query = queryText(params.q, 120);
  const date = queryText(params.date, 10);
  const page = Math.max(1, Number.parseInt(queryText(params.page, 6), 10) || 1);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? DateTime.fromISO(date, { zone: station.timezone }) : null;
  const on = day?.isValid ? day : null;
  const filtering = Boolean(query || on);

  const log = await db.trackPlays.list({ stationId: station.id, search: query || undefined, from: on?.startOf("day").toJSDate(), to: on?.endOf("day").toJSDate() }, { page, perPage: PER_PAGE });
  // Auvyra's own log starts when it was installed. Until then AzuraCast's short history stands in.
  const songs: ListedSong[] =
    log.items.length > 0 || filtering
      ? log.items.map((play) => ({ id: play.id, title: play.title, artist: play.artist, art: play.art, playedAt: Math.floor(play.playedAt.getTime() / 1000) }))
      : await getPublicRecentSongs(station.id);

  const days = new Map<string, ListedSong[]>();
  for (const song of songs) {
    const label = formatDate(new Date(song.playedAt * 1000), station.timezone);
    days.set(label, [...(days.get(label) ?? []), song]);
  }
  const link = (next: number) => {
    const search = new URLSearchParams(Object.entries({ q: query, date: on ? date : "", page: String(next) }).filter(([, value]) => value));
    return `/recently-played?${search.toString()}`;
  };

  return (
    <>
      <PageHero eyebrow={station.name} title={settings.title || "Recently played"} description={settings.description || "Heard something you liked? Here is what we have been playing."}>
        <NowPlayingChip />
        <form action="/recently-played" className="mt-5 flex max-w-2xl flex-wrap gap-2">
          <Input name="q" type="search" defaultValue={query} placeholder={t("Song or artist")} aria-label={t("Search played songs")} className="min-w-40 flex-1 bg-surface/80" />
          <Input name="date" type="date" defaultValue={on ? date : ""} aria-label={t("Played on")} className="w-auto bg-surface/80" />
          <Button type="submit">
            <Search aria-hidden="true" /> {t("Search")}
          </Button>
          {filtering && (
            <Button asChild variant="ghost">
              <Link href="/recently-played">{t("Clear")}</Link>
            </Button>
          )}
        </form>
      </PageHero>
      <PageBlocks blocks={settings.blocks} place="above" />
      <PageBody className="site-stack">
        {songs.length === 0 && <EmptyNote>{filtering ? "Nothing matched that search." : "Tracks appear here as the station plays them."}</EmptyNote>}
        {[...days].map(([label, played]) => (
          <RailSection key={label} title={label} icon={CalendarDays}>
            <SongGrid songs={played} timezone={station.timezone} />
          </RailSection>
        ))}
        <Pager page={log.page} totalPages={log.totalPages} href={link} />
      </PageBody>
      <PageBlocks blocks={settings.blocks} />
    </>
  );
}

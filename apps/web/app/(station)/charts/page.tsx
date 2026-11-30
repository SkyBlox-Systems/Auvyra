import { cn } from "@auvyra/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageBlocks } from "@/components/station/blocks";
import { ArtistList, EmptyNote, PageBody, PageHero, PlayedTrackList, TopTrackList } from "@/components/station/sections";
import { getPublicSite, pageMetadata, queryText, sitePage, type SearchParams } from "@/lib/public-site";
import { getT } from "@/lib/i18n/server";

export const generateMetadata = pageMetadata("charts", "Top Tracks");

const SHOWN = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

const VIEWS = { liked: "Most liked", played: "Most played", artists: "Top artists" };
const PERIODS = { "7": "This week", "30": "This month", all: "All time" };

type View = keyof typeof VIEWS;
type Period = keyof typeof PERIODS;

const pick = <Key extends string>(options: Record<Key, string>, value: string, fallback: Key): Key => (value in options ? (value as Key) : fallback);

function Tab({ href, active, children }: { href: string; active: boolean; children: string }) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={cn("rounded-full border px-3 py-1 text-sm transition-colors", active ? "border-primary bg-primary/15 text-foreground" : "border-border text-muted hover:text-foreground")}
    >
      {children}
    </Link>
  );
}

export default async function ChartsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const t = await getT();
  const { station, config } = await getPublicSite();
  if (!config.features.likes) notFound();
  const settings = sitePage(config, "charts");
  const params = await searchParams;
  const view = pick<View>(VIEWS, queryText(params.view, 10), "liked");
  const period = pick<Period>(PERIODS, queryText(params.period, 5), "7");
  const log = { stationId: station.id, from: period === "all" ? undefined : new Date(new Date().getTime() - Number(period) * DAY_MS) };

  const href = (next: { view?: View; period?: Period }) => {
    const query = new URLSearchParams({ view: next.view ?? view, period: next.period ?? period }).toString();
    return `/charts?${query}`;
  };

  return (
    <>
      <PageHero eyebrow={station.name} title={settings.title || "Top tracks"} description={settings.description || "The songs our listeners love most."} />
      <PageBlocks blocks={settings.blocks} place="above" />
      <PageBody>
        <nav aria-label={t("Charts")} className="mb-3 flex flex-wrap gap-2">
          {(Object.keys(VIEWS) as View[]).map((key) => (
            <Tab key={key} href={href({ view: key })} active={key === view}>
              {t(VIEWS[key])}
            </Tab>
          ))}
        </nav>
        {view !== "liked" && (
          <nav aria-label={t("Period")} className="mb-5 flex flex-wrap gap-2">
            {(Object.keys(PERIODS) as Period[]).map((key) => (
              <Tab key={key} href={href({ period: key })} active={key === period}>
                {t(PERIODS[key])}
              </Tab>
            ))}
          </nav>
        )}
        <Chart view={view} stationId={station.id} log={log} />
      </PageBody>
      <PageBlocks blocks={settings.blocks} />
    </>
  );
}

async function Chart({ view, stationId, log }: { view: View; stationId: string; log: { stationId: string; from?: Date } }) {
  const { db } = await getPublicSite();
  if (view === "liked") {
    const tracks = await db.trackLikes.top(stationId, SHOWN);
    return tracks.length > 0 ? <TopTrackList tracks={tracks} /> : <EmptyNote>Like a song while it plays, and it will show up here.</EmptyNote>;
  }
  if (view === "played") {
    const tracks = await db.trackPlays.topTracks(log, SHOWN);
    return tracks.length > 0 ? <PlayedTrackList tracks={tracks} /> : <EmptyNote>This chart fills up as the station plays music.</EmptyNote>;
  }
  const artists = await db.trackPlays.topArtists(log, SHOWN);
  return artists.length > 0 ? <ArtistList artists={artists} /> : <EmptyNote>This chart fills up as the station plays music.</EmptyNote>;
}

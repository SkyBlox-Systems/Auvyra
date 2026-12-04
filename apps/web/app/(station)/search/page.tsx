import { Button, Input } from "@auvyra/ui";
import { CalendarDays, Disc3, FileText, Mic2, Newspaper, PenLine, Radio, Search, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageBlocks } from "@/components/station/blocks";
import { EmptyNote, PageBody, PageHero, RailSection } from "@/components/station/sections";
import { formatDate, formatTime } from "@/lib/format";
import { getPublicSite, pageMetadata, sitePage, queryText } from "@/lib/public-site";
import { eventData } from "@/lib/services/community";
import { getI18n } from "@/lib/i18n/server";

export const generateMetadata = pageMetadata("search", "Search");

const LIMIT = 8;

interface Result {
  key: string;
  href: string;
  title: string;
  note?: string;
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { t, language } = await getI18n();
  const { db, station, config } = await getPublicSite();
  if (!config.features.search) notFound();
  const settings = sitePage(config, "search");
  // ?q=a&q=b gives a list, which is ignored, as on every other page, instead of crashing the page.
  const query = queryText((await searchParams).q, 120);
  const stationId = station.id;
  const timezone = station.timezone;
  const matches = (value: string) => value.toLowerCase().includes(query.toLowerCase());
  const posts = { stationId, status: "published" as const, search: query, publishedBefore: new Date() };

  const groups: { title: string; icon: LucideIcon; results: Result[] }[] = [];
  if (query) {
    const [news, articles, pages, presenters, shows, events, plays] = await Promise.all([
      db.news.list(posts, { perPage: LIMIT }),
      db.articles.list(posts, { perPage: LIMIT }),
      db.pages.list(posts, { perPage: LIMIT }),
      db.presenters.list({ stationId }, { perPage: 100 }),
      db.shows.listActive(stationId),
      config.features.events ? db.records.list({ stationId, kind: "event", status: "published" }, { perPage: 100 }) : null,
      db.trackPlays.list({ stationId, search: query }, { perPage: LIMIT }),
    ]);
    groups.push(
      { title: "Shows", icon: Radio, results: shows.filter((show) => matches(show.name)).slice(0, LIMIT).map((show) => ({ key: show.id, href: `/shows/${show.slug}`, title: show.name, note: show.description })) },
      { title: "Presenters", icon: Mic2, results: presenters.items.filter((item) => item.status !== "inactive" && matches(item.name)).slice(0, LIMIT).map((item) => ({ key: item.id, href: `/presenters/${item.slug}`, title: item.name })) },
      { title: "News", icon: Newspaper, results: news.items.map((item) => ({ key: item.id, href: `/news/${item.slug}`, title: item.title, note: item.publishedAt ? formatDate(item.publishedAt, timezone, language) : undefined })) },
      { title: "Articles", icon: PenLine, results: articles.items.map((item) => ({ key: item.id, href: `/articles/${item.slug}`, title: item.title, note: item.excerpt ?? undefined })) },
      { title: "Pages", icon: FileText, results: pages.items.map((item) => ({ key: item.id, href: `/${item.slug}`, title: item.title })) },
      {
        title: "Events",
        icon: CalendarDays,
        results: (events?.items ?? [])
          .flatMap((record) => {
            const event = eventData(record);
            return event && matches(event.title) ? [{ key: record.id, href: `/events/${record.value}`, title: event.title, note: formatDate(new Date(event.startsAt), timezone, language) }] : [];
          })
          .slice(0, LIMIT),
      },
      { title: "Songs we played", icon: Disc3, results: plays.items.map((play) => ({ key: play.id, href: `/recently-played?q=${encodeURIComponent(play.title)}`, title: play.title, note: `${play.artist} · ${formatDate(play.playedAt, timezone, language)}, ${formatTime(play.playedAt, timezone, language)}` })) },
    );
  }
  const found = groups.filter((group) => group.results.length > 0);

  return (
    <>
      <PageHero eyebrow={station.name} title={settings.title || "Search"} description={settings.description || "Find shows, presenters, news and songs."}>
        <form action="/search" className="mt-5 flex max-w-xl gap-2">
          <Input name="q" type="search" defaultValue={query} placeholder={t("What are you looking for?")} aria-label={t("Search the site")} className="bg-surface/80" />
          <Button type="submit">
            <Search aria-hidden="true" /> {t("Search")}
          </Button>
        </form>
      </PageHero>
      <PageBlocks blocks={settings.blocks} place="above" />
      <PageBody className="site-stack">
        {query && found.length === 0 && <EmptyNote>{t("Nothing matched “{query}”.", { query })}</EmptyNote>}
        {found.map((group) => (
          <RailSection key={group.title} title={group.title} icon={group.icon}>
            <ul className="grid gap-1.5">
              {group.results.map((result) => (
                <li key={result.key}>
                  <Link href={result.href} className="site-card block rounded-md border border-border bg-surface px-3 py-2 transition-colors hover:border-primary/60">
                    <span className="block truncate font-medium">{result.title}</span>
                    {result.note && <span className="block truncate text-xs text-muted">{result.note}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </RailSection>
        ))}
      </PageBody>
      <PageBlocks blocks={settings.blocks} />
    </>
  );
}

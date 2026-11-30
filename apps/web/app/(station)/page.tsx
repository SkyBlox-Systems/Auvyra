import { Button, Card, cn, Input } from "@auvyra/ui";
import { CalendarClock, Disc3, Heart, History, Newspaper, PenLine, Radio, Sparkles, Users } from "lucide-react";
import Link from "next/link";
import { BlockView, hideClass } from "@/components/station/blocks";
import { BrandIcon } from "@/components/station/brand-icon";
import { FeaturedCarousel } from "@/components/station/featured-carousel";
import { HomeDeck } from "@/components/station/home-deck";
import { JsonLd } from "@/components/station/json-ld";
import { ComingUpList, EmptyNote, OnAirStrip, PostMosaic, PresenterGrid, RailSection, SongRail, TopTrackList } from "@/components/station/sections";
import { Widget } from "@/components/station/widgets";
import { getPublicRecentSongs } from "@/lib/azuracast";
import { getEnv } from "@/lib/env";
import { getSongCatalog } from "@/lib/listener-features";
import { getOnAir, getPublicSite, toPost } from "@/lib/public-site";
import { loadApplicationsConfig } from "@/lib/services/applications";
import { blockName, HOMEPAGE_SECTIONS, isWithinDates, sectionColumn, type HomepageSection, type HomepageSectionId, type SectionColumn, type WidgetKind } from "@/lib/site-config";
import { getT } from "@/lib/i18n/server";

const POSTS_PER_SECTION = 7;
const FEATURED_SLIDES = 5;
const COMING_UP_SHOWS = 5;
const HOMEPAGE_TOP_TRACKS = 5;

/** Sections drawn by a live feature, which decides for itself whether it has anything to show. */
const WIDGET_SECTIONS: Partial<Record<HomepageSectionId, WidgetKind>> = {
  "next-show": "next-show",
  events: "events",
  competitions: "competitions",
  poll: "polls",
  shoutouts: "shoutout",
  "shoutout-wall": "shoutout-wall",
  newsletter: "newsletter",
};

export default async function StationHomePage() {
  const t = await getT();
  const { db, station, config, preview } = await getPublicSite();
  const stationId = station.id;
  const { features } = config;
  // Out-of-season sections stay in the builder, so a station can still find them.
  const enabled = config.homepage.filter((section) => section.enabled && (preview || isWithinDates(section.showFrom, section.showUntil)));
  const wants = (id: HomepageSectionId) => enabled.some((section) => section.id === id);
  const titled = (id: HomepageSectionId, fallback: string) => enabled.find((section) => section.id === id)?.title || fallback;

  const [onAir, news, articles, presenters, songs, applications, catalog, topTracks] = await Promise.all([
    wants("hero") || wants("on-air") || wants("coming-up") ? getOnAir(stationId) : null,
    wants("news") || wants("featured") ? db.news.listPublished(stationId, { perPage: POSTS_PER_SECTION }) : null,
    wants("articles") || wants("featured") ? db.articles.listPublished(stationId, { perPage: POSTS_PER_SECTION }) : null,
    wants("presenters") ? db.presenters.list({ stationId, status: "active" }, { perPage: 6 }) : null,
    wants("recently-played") ? getPublicRecentSongs(stationId) : null,
    loadApplicationsConfig(db, stationId),
    wants("requests") && features.requests ? getSongCatalog(stationId) : null,
    wants("top-tracks") && features.likes ? db.trackLikes.top(stationId, HOMEPAGE_TOP_TRACKS) : null,
  ]);

  const newsPosts = (news?.items ?? []).map((item) => toPost("/news", item));
  const articlePosts = (articles?.items ?? []).map((item) => toPost("/articles", item));
  const slides = [...newsPosts, ...articlePosts]
    .flatMap((post) => (post.imageUrl ? [{ id: post.id, href: post.href, title: post.title, imageUrl: post.imageUrl, label: post.category ?? t("Featured"), date: post.publishedAt }] : []))
    .toSorted((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0))
    .slice(0, FEATURED_SLIDES);
  // The next two shows are already in the on-air row.
  const comingUp = (onAir?.weekAhead ?? []).slice(wants("on-air") ? onAir?.upcoming.length : 0).slice(0, COMING_UP_SHOWS);

  const sections: Partial<Record<HomepageSectionId, () => React.ReactNode>> = {
    "on-air": () =>
      onAir &&
      (onAir.current || onAir.upcoming.length > 0) && (
        <RailSection title={titled("on-air", "Shows")} icon={Radio} href="/schedule" linkLabel="Full schedule">
          <OnAirStrip current={onAir.current} upcoming={onAir.upcoming} timezone={station.timezone} />
        </RailSection>
      ),
    featured: () =>
      slides.length > 0 && (
        <RailSection title={titled("featured", "Featured")} icon={Sparkles}>
          <FeaturedCarousel slides={slides} />
        </RailSection>
      ),
    news: () =>
      wants("news") &&
      newsPosts.length > 0 && (
        <RailSection title={titled("news", "Latest news")} icon={Newspaper} href="/news" linkLabel="All news">
          <PostMosaic posts={newsPosts} />
        </RailSection>
      ),
    articles: () =>
      wants("articles") &&
      articlePosts.length > 0 && (
        <RailSection title={titled("articles", "Articles")} icon={PenLine} href="/articles" linkLabel="All articles">
          <PostMosaic posts={articlePosts} />
        </RailSection>
      ),
    presenters: () =>
      presenters &&
      presenters.items.length > 0 && (
        <RailSection title={titled("presenters", "Meet the team")} icon={Users} href="/presenters" linkLabel="All presenters">
          <PresenterGrid presenters={presenters.items} />
        </RailSection>
      ),
    "recently-played": () =>
      songs && (
        <RailSection title={titled("recently-played", "Recently played")} icon={History} href="/recently-played" linkLabel="Full history">
          {songs.length > 0 ? <SongRail songs={songs.slice(0, 6)} /> : <EmptyNote>Tracks appear here as the station plays them.</EmptyNote>}
        </RailSection>
      ),
    "coming-up": () =>
      comingUp.length > 0 && (
        <RailSection title={titled("coming-up", "Later this week")} icon={CalendarClock} href="/schedule" linkLabel="Full schedule">
          <ComingUpList shows={comingUp} timezone={station.timezone} />
        </RailSection>
      ),
    requests: () =>
      catalog?.state === "ok" &&
      catalog.songs.length > 0 && (
        <RailSection title={titled("requests", "Request a song")} icon={Disc3} href="/requests" linkLabel="Browse all">
          <form action="/requests" className="flex gap-2">
            <Input name="q" type="search" placeholder={t("Song or artist")} aria-label={t("Search songs to request")} />
            <Button type="submit" variant="secondary">
              {t("Search")}
            </Button>
          </form>
        </RailSection>
      ),
    "top-tracks": () =>
      topTracks &&
      topTracks.length > 0 && (
        <RailSection title={titled("top-tracks", "Top tracks")} icon={Heart} href="/charts" linkLabel="Full chart">
          <TopTrackList tracks={topTracks} compact />
        </RailSection>
      ),
  };

  const sectionContent = (section: HomepageSection, fullWidth: boolean) => {
    if (section.block) return <BlockView block={section.block} editing={preview} fullWidth={fullWidth} />;
    const id = section.id as HomepageSectionId;
    const widget = WIDGET_SECTIONS[id];
    return widget ? <Widget kind={widget} title={section.title} /> : sections[id]?.();
  };

  /** The hero is the band at the top, wherever it is in the list. */
  const render = (column: SectionColumn) =>
    enabled
      .filter((section) => section.id !== "hero" && sectionColumn(section) === column)
      .flatMap((section) => {
        const fullWidth = column === "top" || column === "bottom";
        const label = section.block ? blockName(section.block) : HOMEPAGE_SECTIONS[section.id as HomepageSectionId];
        const content = sectionContent(section, fullWidth);
        if (!content) return [];
        const wrapped = fullWidth && !section.block ? <div className="site-width mx-auto px-4 py-4 sm:px-8">{content}</div> : content;
        return [
          <div key={section.id} data-builder-id={section.id} data-builder-label={label} className={hideClass(section.hideOn) || undefined}>
            {wrapped}
          </div>,
        ];
      });

  const top = render("top");
  const bottom = render("bottom");
  const filled = render("main");
  // A live feature may turn out empty, so only fixed sections count towards the page having a shape.
  const hasFixedContent = filled.some((element) => !(String(element.key) in WIDGET_SECTIONS));
  const main = hasFixedContent
    ? filled
    : [
        ...filled,
        ...[
          wants("on-air") && (
            <RailSection key="on-air" title={titled("on-air", "Shows")} icon={Radio} href="/schedule" linkLabel="Full schedule">
              <EmptyNote>The schedule is being finalized.</EmptyNote>
            </RailSection>
          ),
          wants("news") && (
            <RailSection key="news" title={titled("news", "Latest news")} icon={Newspaper} href="/news" linkLabel="All news">
              <EmptyNote>News will appear here.</EmptyNote>
            </RailSection>
          ),
        ].filter(Boolean),
      ];
  const about = config.tagline || station.description;
  const sidebar = [
    ...(about || applications.open.length > 0 || station.socialLinks.length > 0
      ? [
          <Card key="welcome" className="p-5 text-center">
            <h2 className="font-display text-sm font-semibold tracking-[0.12em] uppercase">{t("New to {station}?", { station: station.name })}</h2>
            {about && <p className="mt-2 text-sm text-muted">{about}</p>}
            {applications.open.length > 0 && (
              <Button asChild variant="secondary" className="mt-4 w-full">
                <Link href="/apply">{t("Apply now")}</Link>
              </Button>
            )}
            {station.socialLinks.length > 0 && (
              <ul className="mt-4 flex flex-wrap justify-center gap-3 text-muted">
                {station.socialLinks.map((link) => (
                  <li key={link.url}>
                    <a href={link.url} rel="noopener noreferrer me" aria-label={link.platform} className="block transition-colors hover:text-foreground">
                      <BrandIcon platform={link.platform} className="size-5" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </Card>,
        ]
      : []),
    ...render("sidebar"),
  ];

  const host = onAir?.current ? { name: onAir.current.presenterNames || onAir.current.name, imageUrl: onAir.current.presenterPhotoUrl ?? onAir.current.artworkUrl } : null;

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "RadioStation",
          name: station.name,
          description: about || undefined,
          url: getEnv().APP_URL,
          logo: station.branding.logoUrl ?? undefined,
          sameAs: station.socialLinks.map((link) => link.url),
        }}
      />
      {wants("hero") ? (
        <HomeDeck name={station.name} logoUrl={station.branding.logoUrl} host={host} options={config.deck} />
      ) : (
        <h1 className="sr-only">{station.name}</h1>
      )}
      {(top.length > 0 || preview) && (
        <div data-builder-zone="top" className="grid gap-4 pt-4">
          {top}
        </div>
      )}
      <div className={cn("site-width mx-auto grid grid-cols-1 gap-[var(--site-gap)] px-4 py-8 sm:px-8", (preview || (main.length > 0 && sidebar.length > 0)) && "lg:grid-cols-[minmax(0,1fr)_20rem]")}>
        {(main.length > 0 || preview) && (
          <div data-builder-zone="main" className="site-stack min-w-0 content-start">
            {main}
          </div>
        )}
        {(sidebar.length > 0 || preview) && (
          <div data-builder-zone="sidebar" className="site-stack min-w-0 content-start">
            {sidebar}
          </div>
        )}
      </div>
      {(bottom.length > 0 || preview) && (
        <div data-builder-zone="bottom" className="grid gap-4 pb-8">
          {bottom}
        </div>
      )}
    </>
  );
}

import { Button, Card, Input } from "@auvyra/ui";
import { MessageCircleHeart, Search } from "lucide-react";
import { notFound } from "next/navigation";
import { Pager } from "@/components/dashboard/ui";
import { PageBlocks } from "@/components/station/blocks";
import { ShoutoutForm } from "@/components/station/community";
import { RequestRow } from "@/components/station/request-button";
import { EmptyNote, PageBody, PageHero, RailSection } from "@/components/station/sections";
import { getSongCatalog, searchCatalog } from "@/lib/listener-features";
import { getPublicSite, pageMetadata, queryText, sitePage, type SearchParams } from "@/lib/public-site";
import { getT } from "@/lib/i18n/server";

export const generateMetadata = pageMetadata("requests", "Song Requests");

const PER_PAGE = 30;

export default async function RequestsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const t = await getT();
  const { station, config } = await getPublicSite();
  if (!config.features.requests) notFound();
  const settings = sitePage(config, "requests");
  const params = await searchParams;
  const query = queryText(params.q, 100);
  const page = Math.max(1, Number.parseInt(queryText(params.page, 6), 10) || 1);
  const catalog = await getSongCatalog(station.id);
  const matches = catalog.state === "ok" ? searchCatalog(catalog.songs, query) : [];
  const totalPages = Math.max(1, Math.ceil(matches.length / PER_PAGE));
  const search = query ? `q=${encodeURIComponent(query)}&` : "";

  return (
    <>
      <PageHero eyebrow={station.name} title={settings.title || "Request a song"} description={settings.description || "Pick a track and we will queue it up."}>
        {catalog.state === "ok" && (
          <form action="/requests" className="mt-5 flex max-w-xl gap-2">
            <Input name="q" type="search" defaultValue={query} placeholder={t("Search by song, artist or album")} aria-label={t("Search songs")} className="bg-surface/80" />
            <Button type="submit">
              <Search aria-hidden="true" /> {t("Search")}
            </Button>
          </form>
        )}
      </PageHero>
      <PageBlocks blocks={settings.blocks} place="above" />
      <PageBody className={config.features.shoutouts ? "grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]" : undefined}>
        <div className="min-w-0">
          {catalog.state === "closed" ? (
            <EmptyNote>Requests are closed right now. Check back soon.</EmptyNote>
          ) : matches.length === 0 ? (
            <EmptyNote>{query ? t("Nothing matched “{query}”.", { query }) : t("No songs are available to request right now.")}</EmptyNote>
          ) : (
            <>
              <p className="mb-3 text-sm text-muted tabular-nums">
                {matches.length} {matches.length === 1 ? "song" : "songs"}
              </p>
              <ul className="grid grid-cols-1 gap-2">
                {matches.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((song) => (
                  <RequestRow key={song.requestId} song={song} shoutouts={config.features.shoutouts} />
                ))}
              </ul>
              <Pager page={page} totalPages={totalPages} href={(next) => `/requests?${search}page=${next}`} />
            </>
          )}
        </div>
        {config.features.shoutouts && (
          <div id="shoutout" className="scroll-mt-20">
            <RailSection title="Send a shoutout" icon={MessageCircleHeart}>
              <Card className="p-4">
                <ShoutoutForm />
              </Card>
            </RailSection>
          </div>
        )}
      </PageBody>
      <PageBlocks blocks={settings.blocks} />
    </>
  );
}

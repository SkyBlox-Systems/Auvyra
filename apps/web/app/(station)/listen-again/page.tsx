import { Button } from "@auvyra/ui";
import { Rss } from "lucide-react";
import { notFound } from "next/navigation";
import { PageBlocks } from "@/components/station/blocks";
import { RecordingList } from "@/components/station/recordings";
import { EmptyNote, PageBody, PageHero } from "@/components/station/sections";
import { getPublicSite, pageMetadata, sitePage } from "@/lib/public-site";
import { publicRecordings } from "@/lib/services/listen-again";

export const generateMetadata = pageMetadata("listen-again", "Listen again");

/** How many recordings the page lists, newest first. */
const SHOWN = 60;

export default async function ListenAgainPage() {
  const { db, station, config } = await getPublicSite();
  if (!config.features.listenAgain) notFound();
  const settings = sitePage(config, "listen-again");
  const recordings = (await publicRecordings(db, station.id)).slice(0, SHOWN);

  return (
    <>
      <PageHero eyebrow={station.name} title={settings.title || "Listen again"} description={settings.description || "Missed a show? Catch up on recent live shows here."} />
      <PageBlocks blocks={settings.blocks} place="above" />
      <PageBody className="site-stack">
        {recordings.length === 0 ? (
          <EmptyNote>There are no recordings yet. Shows appear here after they&apos;re broadcast live.</EmptyNote>
        ) : (
          <>
            <div>
              <Button asChild variant="secondary" size="sm">
                <a href="/listen-again/feed.xml">
                  <Rss aria-hidden="true" /> Subscribe in a podcast app
                </a>
              </Button>
            </div>
            <RecordingList recordings={recordings} timezone={station.timezone} />
          </>
        )}
      </PageBody>
      <PageBlocks blocks={settings.blocks} />
    </>
  );
}

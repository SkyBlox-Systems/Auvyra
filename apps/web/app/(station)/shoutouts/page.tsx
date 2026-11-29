import { Card } from "@auvyra/ui";
import { MessageCircleHeart, PenLine } from "lucide-react";
import { notFound } from "next/navigation";
import { Pager } from "@/components/dashboard/ui";
import { PageBlocks } from "@/components/station/blocks";
import { ShoutoutForm } from "@/components/station/community";
import { EmptyNote, PageBody, PageHero, RailSection } from "@/components/station/sections";
import { ShoutoutList } from "@/components/station/widgets";
import { getPublicSite, pageMetadata, sitePage } from "@/lib/public-site";

export const generateMetadata = pageMetadata("shoutouts", "Shoutouts");

export default async function ShoutoutsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { db, station, config } = await getPublicSite();
  if (!config.features.shoutouts) notFound();
  const settings = sitePage(config, "shoutouts");
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1);
  const wall = config.features.shoutoutWall ? await db.records.list({ stationId: station.id, kind: "shoutout", status: "approved" }, { page, perPage: 20 }) : null;

  return (
    <>
      <PageHero eyebrow={station.name} title={settings.title || "Shoutouts"} description={settings.description || "Say hello, or send a message to someone listening."} />
      <PageBlocks blocks={settings.blocks} place="above" />
      <PageBody className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          {wall && (
            <RailSection title="From our listeners" icon={MessageCircleHeart}>
              {wall.items.length > 0 ? <ShoutoutList items={wall.items} timezone={station.timezone} /> : <EmptyNote>Be the first to send one.</EmptyNote>}
              <Pager page={wall.page} totalPages={wall.totalPages} href={(next) => `/shoutouts?page=${next}`} />
            </RailSection>
          )}
        </div>
        <RailSection title="Send yours" icon={PenLine}>
          <Card className="p-4">
            <ShoutoutForm />
          </Card>
        </RailSection>
      </PageBody>
      <PageBlocks blocks={settings.blocks} />
    </>
  );
}

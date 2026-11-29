import { Trophy } from "lucide-react";
import { notFound } from "next/navigation";
import { PageBlocks } from "@/components/station/blocks";
import { EmptyNote, PageBody, PageHero, RailSection } from "@/components/station/sections";
import { CompetitionCard } from "@/components/station/widgets";
import { getPublicSite, pageMetadata, sitePage } from "@/lib/public-site";

export const generateMetadata = pageMetadata("competitions", "Competitions");

export default async function CompetitionsPage() {
  const { db, station, config } = await getPublicSite();
  if (!config.features.competitions) notFound();
  const settings = sitePage(config, "competitions");
  const [open, closed] = await Promise.all([
    db.records.list({ stationId: station.id, kind: "competition", status: "open" }, { perPage: 30 }),
    db.records.list({ stationId: station.id, kind: "competition", status: "closed" }, { perPage: 12 }),
  ]);

  return (
    <>
      <PageHero eyebrow={station.name} title={settings.title || "Competitions"} description={settings.description || "Enter for your chance to win."} />
      <PageBlocks blocks={settings.blocks} place="above" />
      <PageBody className="site-stack">
        {open.items.length === 0 && closed.items.length === 0 && <EmptyNote>No competitions are running right now. Check back soon.</EmptyNote>}
        {open.items.length > 0 && (
          <RailSection title="Enter now" icon={Trophy}>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {open.items.map((record) => (
                <li key={record.id}>
                  <CompetitionCard record={record} />
                </li>
              ))}
            </ul>
          </RailSection>
        )}
        {closed.items.length > 0 && (
          <RailSection title="Closed" icon={Trophy}>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {closed.items.map((record) => (
                <li key={record.id}>
                  <CompetitionCard record={record} />
                </li>
              ))}
            </ul>
          </RailSection>
        )}
      </PageBody>
      <PageBlocks blocks={settings.blocks} />
    </>
  );
}

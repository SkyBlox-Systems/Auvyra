import { Badge, Card } from "@auvyra/ui";
import { BriefcaseBusiness, PenLine } from "lucide-react";
import { ApplyForm } from "@/components/station/apply-form";
import { PageBlocks } from "@/components/station/blocks";
import { EmptyNote, PageBody, PageHero, RailSection } from "@/components/station/sections";
import { getPublicSite, pageMetadata, sitePage } from "@/lib/public-site";
import { loadApplicationsConfig, positionLabels } from "@/lib/services/applications";

export const generateMetadata = pageMetadata("apply", "Join the team");

export default async function ApplyPage() {
  const { db, station, config: site } = await getPublicSite();
  const settings = sitePage(site, "apply");
  const config = await loadApplicationsConfig(db, station.id);
  const positions = config.open.map((value) => ({ value, label: positionLabels[value] }));

  return (
    <>
      <PageHero eyebrow={station.name} title={settings.title || "Join the team"} description={config.open.length > 0 ? settings.description || config.intro || `Help us make ${station.name} even better.` : undefined} />
      <PageBlocks blocks={settings.blocks} place="above" />
      {positions.length === 0 ? (
        <PageBody>
          <EmptyNote>We are not recruiting right now. Check back soon.</EmptyNote>
        </PageBody>
      ) : (
        <PageBody className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <RailSection title="Your application" icon={PenLine}>
            <Card className="p-5 sm:p-6">
              <ApplyForm positions={positions} questions={config.questions} />
            </Card>
          </RailSection>
          <RailSection title="Open positions" icon={BriefcaseBusiness}>
            <ul className="flex flex-wrap gap-2">
              {positions.map((position) => (
                <li key={position.value}>
                  <Badge>{position.label}</Badge>
                </li>
              ))}
            </ul>
          </RailSection>
        </PageBody>
      )}
      <PageBlocks blocks={settings.blocks} />
    </>
  );
}

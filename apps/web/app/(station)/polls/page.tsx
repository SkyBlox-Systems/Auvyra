import { Vote } from "lucide-react";
import { notFound } from "next/navigation";
import { PageBlocks } from "@/components/station/blocks";
import { PollCard } from "@/components/station/community";
import { EmptyNote, PageBody, PageHero, RailSection } from "@/components/station/sections";
import { listenerId } from "@/lib/listener-features";
import { getPublicSite, pageMetadata, sitePage } from "@/lib/public-site";
import { pollResults } from "@/lib/services/community";

export const generateMetadata = pageMetadata("polls", "Polls");

export default async function PollsPage() {
  const { db, station, config } = await getPublicSite();
  if (!config.features.polls) notFound();
  const settings = sitePage(config, "polls");
  const voter = await listenerId(false);
  const load = async (status: "open" | "closed") => {
    const { items } = await db.records.list({ stationId: station.id, kind: "poll", status }, { perPage: 20 });
    return (await Promise.all(items.map((poll) => pollResults(db, poll, voter)))).filter((poll) => poll !== null);
  };
  const [open, closed] = await Promise.all([load("open"), load("closed")]);

  return (
    <>
      <PageHero eyebrow={station.name} title={settings.title || "Polls"} description={settings.description || "Tell us what you think."} />
      <PageBlocks blocks={settings.blocks} place="above" />
      <PageBody className="site-stack">
        {open.length === 0 && closed.length === 0 && <EmptyNote>There are no polls right now. Check back soon.</EmptyNote>}
        {open.length > 0 && (
          <RailSection title="Vote now" icon={Vote}>
            <ul className="grid gap-3 md:grid-cols-2">
              {open.map((poll) => (
                <li key={poll.id}>
                  <PollCard initial={poll} />
                </li>
              ))}
            </ul>
          </RailSection>
        )}
        {closed.length > 0 && (
          <RailSection title="Past results" icon={Vote}>
            <ul className="grid gap-3 md:grid-cols-2">
              {closed.map((poll) => (
                <li key={poll.id}>
                  <PollCard initial={poll} />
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

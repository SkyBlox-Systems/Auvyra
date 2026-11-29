import { CalendarDays, History } from "lucide-react";
import { notFound } from "next/navigation";
import { PageBlocks } from "@/components/station/blocks";
import { EmptyNote, PageBody, PageHero, RailSection } from "@/components/station/sections";
import { EventCard } from "@/components/station/widgets";
import { getPublicSite, pageMetadata, sitePage } from "@/lib/public-site";
import { eventData } from "@/lib/services/community";

export const generateMetadata = pageMetadata("events", "Events");

export default async function EventsPage() {
  const { db, station, config } = await getPublicSite();
  if (!config.features.events) notFound();
  const settings = sitePage(config, "events");
  const { items } = await db.records.list({ stationId: station.id, kind: "event", status: "published" }, { perPage: 100 });
  const now = new Date().getTime();
  const dated = items.flatMap((record) => {
    const event = eventData(record);
    return event ? [{ record, starts: new Date(event.startsAt).getTime(), ends: new Date(event.endsAt ?? event.startsAt).getTime() }] : [];
  });
  const upcoming = dated.filter((item) => item.ends >= now).toSorted((a, b) => a.starts - b.starts);
  const past = dated.filter((item) => item.ends < now).toSorted((a, b) => b.starts - a.starts).slice(0, 12);

  return (
    <>
      <PageHero eyebrow={station.name} title={settings.title || "Events"} description={settings.description || "Come and see us."} />
      <PageBlocks blocks={settings.blocks} place="above" />
      <PageBody className="site-stack">
        {dated.length === 0 && <EmptyNote>Nothing is planned just yet. Check back soon.</EmptyNote>}
        {upcoming.length > 0 && (
          <RailSection title="Coming up" icon={CalendarDays}>
            <ul className="grid gap-2 md:grid-cols-2">
              {upcoming.map(({ record }) => (
                <li key={record.id}>
                  <EventCard record={record} timezone={station.timezone} />
                </li>
              ))}
            </ul>
          </RailSection>
        )}
        {past.length > 0 && (
          <RailSection title="Past events" icon={History}>
            <ul className="grid gap-2 md:grid-cols-2">
              {past.map(({ record }) => (
                <li key={record.id}>
                  <EventCard record={record} timezone={station.timezone} />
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

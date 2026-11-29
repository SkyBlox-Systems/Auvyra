import { PageBlocks } from "@/components/station/blocks";
import { EmptyNote, PageBody, PageHero, PresenterCards } from "@/components/station/sections";
import { getOnAir, getPublicSite, pageMetadata, sitePage } from "@/lib/public-site";

export const generateMetadata = pageMetadata("presenters", "Presenters");

export default async function PublicPresentersPage() {
  const { db, station, config } = await getPublicSite();
  const settings = sitePage(config, "presenters");
  const [{ items }, onAir] = await Promise.all([db.presenters.list({ stationId: station.id }, { perPage: 100 }), getOnAir(station.id)]);
  const visible = items.filter((presenter) => presenter.status !== "inactive");

  return (
    <>
      <PageHero eyebrow={station.name} title={settings.title || "Presenters"} description={settings.description || "The voices behind the station."} />
      <PageBlocks blocks={settings.blocks} place="above" />
      <PageBody>{visible.length > 0 ? <PresenterCards presenters={visible} onAirIds={onAir.current?.presenterIds} /> : <EmptyNote>Our presenters will appear here soon.</EmptyNote>}</PageBody>
      <PageBlocks blocks={settings.blocks} />
    </>
  );
}

import { Button, Card } from "@auvyra/ui";
import { CalendarClock, Cast, Disc3, History, MessageCircleHeart, MessagesSquare, Radio } from "lucide-react";
import Link from "next/link";
import { PageBlocks } from "@/components/station/blocks";
import { ShoutoutForm } from "@/components/station/community";
import { ListenStage, StreamLinks } from "@/components/station/listen-stage";
import { LiveChat } from "@/components/station/live-chat";
import { RecentTracks } from "@/components/station/player-controls";
import { ComingUpList, EmptyNote, OnAirStrip, RailSection } from "@/components/station/sections";
import { getOnAir, getPublicSite, pageMetadata, sitePage } from "@/lib/public-site";
import { getT } from "@/lib/i18n/server";

export const generateMetadata = pageMetadata("listen", "Listen live");

const COMING_UP_SHOWS = 6;

export default async function ListenPage() {
  const t = await getT();
  const { station, config } = await getPublicSite();
  const settings = sitePage(config, "listen");
  const onAir = await getOnAir(station.id);
  const comingUp = onAir.weekAhead.slice(onAir.upcoming.length, onAir.upcoming.length + COMING_UP_SHOWS);

  return (
    <>
      <ListenStage heading={settings.title || t("Listen live to {station}", { station: station.name })} />
      <PageBlocks blocks={settings.blocks} place="above" />
      <div className="mx-auto grid site-width grid-cols-1 gap-8 px-4 py-8 sm:px-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 content-start gap-8">
          {settings.description && <p className="text-lg text-muted">{settings.description}</p>}
          <RailSection title="Shows" icon={Radio} href="/schedule" linkLabel="Full schedule">
            {onAir.current || onAir.upcoming.length > 0 ? (
              <OnAirStrip current={onAir.current} upcoming={onAir.upcoming} timezone={station.timezone} />
            ) : (
              <EmptyNote>The schedule is being finalized.</EmptyNote>
            )}
          </RailSection>
          {comingUp.length > 0 && (
            <RailSection title="Later this week" icon={CalendarClock}>
              <ComingUpList shows={comingUp} timezone={station.timezone} />
            </RailSection>
          )}
          {config.features.shoutouts && (
            <RailSection title="Send a shoutout" icon={MessageCircleHeart}>
              <Card className="p-5">
                <ShoutoutForm />
              </Card>
            </RailSection>
          )}
        </div>
        <div className="grid min-w-0 content-start gap-8">
          {config.features.chat && (
            <RailSection title="Live chat" icon={MessagesSquare}>
              <LiveChat />
            </RailSection>
          )}
          {config.features.requests && (
            <RailSection title="Requests" icon={Disc3}>
              <Button asChild variant="secondary" className="w-full">
                <Link href="/requests">{t("Request a song")}</Link>
              </Button>
            </RailSection>
          )}
          <RailSection title="Recently played" icon={History} href="/recently-played" linkLabel="Full history">
            <RecentTracks />
          </RailSection>
          <RailSection title="Other ways to listen" icon={Cast}>
            <StreamLinks />
          </RailSection>
        </div>
      </div>
      <PageBlocks blocks={settings.blocks} />
    </>
  );
}

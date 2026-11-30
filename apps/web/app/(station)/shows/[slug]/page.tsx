import { Badge, Button } from "@auvyra/ui";
import { ArrowLeft, CalendarClock, CalendarPlus, History, Mic2, Radio } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FavoriteButton, ReminderButton } from "@/components/station/account-forms";
import { Countdown, LocalTime } from "@/components/station/community";
import { RecordingList } from "@/components/station/recordings";
import { EmptyNote, PageBody, RailSection } from "@/components/station/sections";
import { formatDate, formatTime } from "@/lib/format";
import { getCurrentListener } from "@/lib/listener-session";
import { getPublicSite } from "@/lib/public-site";
import { isFavorite, isReminding } from "@/lib/services/accounts";
import { isEmailReady } from "@/lib/services/email";
import { publicRecordings } from "@/lib/services/listen-again";
import { loadShow } from "@/lib/shows";
import { getI18n } from "@/lib/i18n/server";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { show } = await loadShow((await params).slug);
  return { title: show.name, description: show.description.slice(0, 160) || undefined };
}

export default async function ShowPage({ params }: Props) {
  const { t, language } = await getI18n();
  const { show, airings, presenters } = await loadShow((await params).slug);
  const { db, station, config } = await getPublicSite();
  const listener = config.features.accounts ? await getCurrentListener() : null;
  const saved = listener ? await isFavorite(db, station.id, listener.id, "show", show.id) : false;
  const remindable = listener !== null && (await isEmailReady(db, station.id));
  const reminding = remindable ? await isReminding(db, station.id, listener.id, show.id) : false;
  const now = new Date().getTime();
  const onNow = airings.find((airing) => airing.startsAt.getTime() <= now && airing.endsAt.getTime() > now);
  const next = airings.find((airing) => airing.startsAt.getTime() > now);
  const recordings = config.features.listenAgain ? (await publicRecordings(db, station.id)).filter((recording) => recording.show?.id === show.id).slice(0, 6) : [];

  return (
    <PageBody className="grid gap-8 md:grid-cols-[18rem_minmax(0,1fr)]">
      <aside className="grid content-start gap-3">
        {show.artworkUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={show.artworkUrl} alt="" className="aspect-square w-full rounded-xl object-cover" />
        ) : (
          <span className="grid aspect-square w-full place-items-center rounded-xl bg-elevated text-muted">
            <Radio className="size-12" aria-hidden="true" />
          </span>
        )}
        <Button asChild variant="secondary">
          <a href={`/shows/${show.slug}/calendar.ics`}>
            <CalendarPlus aria-hidden="true" /> {t("Add to calendar")}
          </a>
        </Button>
        {config.features.accounts && <FavoriteButton type="show" id={show.id} label="this show" initial={saved} signedIn={listener !== null} />}
        {config.features.accounts && remindable && <ReminderButton showId={show.id} initial={reminding} />}
      </aside>
      <div className="site-stack min-w-0 content-start">
        <div>
          <Link href="/schedule" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-foreground">
            <ArrowLeft className="size-4" aria-hidden="true" /> {t("Full schedule")}
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-4xl font-semibold tracking-tight wrap-anywhere">{show.name}</h1>
            {onNow && <Badge variant="primary">{t("On air now")}</Badge>}
          </div>
          {show.description && <p className="mt-3 whitespace-pre-line text-muted">{show.description}</p>}
        </div>
        {!onNow && next && (
          <RailSection title="Next on air" icon={CalendarClock}>
            <Countdown target={next.startsAt.toISOString()} />
          </RailSection>
        )}
        {presenters.length > 0 && (
          <RailSection title={presenters.length === 1 ? "Your host" : "Your hosts"} icon={Mic2}>
            <ul className="flex flex-wrap gap-2">
              {presenters.map((presenter) => (
                <li key={presenter.id}>
                  <Link href={`/presenters/${presenter.slug}`} className="site-card flex items-center gap-2 rounded-full border border-border bg-surface py-1 pr-3 pl-1 transition-colors hover:border-primary/60">
                    {presenter.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={presenter.photoUrl} alt="" className="size-8 rounded-full object-cover" />
                    ) : (
                      <span className="grid size-8 place-items-center rounded-full bg-elevated text-muted">
                        <Mic2 className="size-4" aria-hidden="true" />
                      </span>
                    )}
                    {presenter.name}
                  </Link>
                </li>
              ))}
            </ul>
          </RailSection>
        )}
        <RailSection title="Upcoming" icon={CalendarClock}>
          {airings.length === 0 ? (
            <EmptyNote>No upcoming dates.</EmptyNote>
          ) : (
            <ul className="grid gap-1.5">
              {airings.slice(0, 8).map((airing) => (
                <li key={airing.date} className="site-card flex flex-wrap items-baseline justify-between gap-x-3 rounded-md border border-border bg-surface px-3 py-2 text-sm">
                  <span>{formatDate(airing.startsAt, station.timezone, language)}</span>
                  <span className="text-muted tabular-nums">
                    {formatTime(airing.startsAt, station.timezone, language)}–{formatTime(airing.endsAt, station.timezone, language)}
                    <LocalTime iso={airing.startsAt.toISOString()} timezone={station.timezone} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </RailSection>
        {recordings.length > 0 && (
          <RailSection title="Listen again" icon={History} href="/listen-again" linkLabel="All recordings">
            <RecordingList recordings={recordings} timezone={station.timezone} showTitle={false} />
          </RailSection>
        )}
      </div>
    </PageBody>
  );
}

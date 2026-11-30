import { expandShows, slugSchema } from "@auvyra/database";
import { Button } from "@auvyra/ui";
import { ArrowLeft, ArrowUpRight, CalendarClock, Mic2, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { FavoriteButton } from "@/components/station/account-forms";
import { AudioBars } from "@/components/station/audio-bars";
import { LocalTime } from "@/components/station/community";
import { EmptyNote, PageBody, RailSection } from "@/components/station/sections";
import { formatDate, formatTime } from "@/lib/format";
import { getCurrentListener } from "@/lib/listener-session";
import { getPublicSite } from "@/lib/public-site";
import { isFavorite } from "@/lib/services/accounts";
import { getI18n } from "@/lib/i18n/server";

const LOOK_AHEAD_MS = 30 * 24 * 60 * 60 * 1000;

interface Props {
  params: Promise<{ slug: string }>;
}

const loadPresenter = cache(async (slug: string) => {
  if (!slugSchema.safeParse(slug).success) notFound();
  const { db, station } = await getPublicSite();
  const presenter = await db.presenters.findBySlug(station.id, slug);
  if (!presenter || presenter.status === "inactive") notFound();
  return presenter;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const presenter = await loadPresenter((await params).slug);
  return { title: presenter.name, description: presenter.bio.slice(0, 160) || undefined };
}

export default async function PublicPresenterPage({ params }: Props) {
  const { t, language } = await getI18n();
  const presenter = await loadPresenter((await params).slug);
  const { db, station, config } = await getPublicSite();
  const listener = config.features.accounts ? await getCurrentListener() : null;
  const saved = listener ? await isFavorite(db, station.id, listener.id, "presenter", presenter.id) : false;
  const { items: shows } = await db.shows.list({ stationId: station.id, presenterId: presenter.id, status: "active" }, { perPage: 20 });
  const now = new Date();
  const occurrences = expandShows(shows, now, new Date(now.getTime() + LOOK_AHEAD_MS));
  const nextAirDate = (showId: string) =>
    occurrences
      .filter((occurrence) => occurrence.showId === showId)
      .toSorted((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
      .at(0)?.startsAt;

  return (
    <>
      <section className="relative overflow-hidden border-b border-border">
        <div
          className="absolute inset-0"
          style={{ backgroundImage: "radial-gradient(60% 130% at 20% 0%, color-mix(in srgb, var(--primary) 18%, transparent), transparent)" }}
        />
        <AudioBars className="absolute inset-x-0 bottom-0 h-full opacity-25 mask-t-from-0% mask-t-to-75%" />
        <div className="animate-rise-in relative mx-auto grid site-width grid-cols-1 items-center gap-8 px-4 py-10 sm:grid-cols-[14rem_1fr] sm:px-8 sm:py-14">
          {presenter.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={presenter.photoUrl} alt="" className="mx-auto aspect-square w-full max-w-56 rounded-xl object-cover shadow-2xl shadow-black/50" />
          ) : (
            <span className="mx-auto grid aspect-square w-full max-w-56 place-items-center rounded-xl bg-elevated text-muted">
              <Mic2 className="size-12" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <Link href="/presenters" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-foreground">
              <ArrowLeft className="size-4" aria-hidden="true" /> {t("All presenters")}
            </Link>
            <h1 className="font-display text-4xl font-semibold tracking-tight wrap-anywhere sm:text-5xl">{presenter.name}</h1>
            {config.features.accounts && (
              <div className="mt-4">
                <FavoriteButton type="presenter" id={presenter.id} label="this presenter" initial={saved} signedIn={listener !== null} />
              </div>
            )}
            {presenter.socialLinks.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2 text-sm">
                {presenter.socialLinks.map((link) => (
                  <li key={link.url}>
                    <Button asChild variant="secondary" size="sm">
                      <a href={link.url} rel="noopener noreferrer">
                        {link.platform} <ArrowUpRight aria-hidden="true" />
                      </a>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
      <PageBody className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          <RailSection title="About" icon={UserRound}>
            {presenter.bio ? <p className="whitespace-pre-line text-muted">{presenter.bio}</p> : <EmptyNote>{t("More about {name} soon.", { name: presenter.name })}</EmptyNote>}
          </RailSection>
        </div>
        {shows.length > 0 && (
          <RailSection title="Shows" icon={CalendarClock} href="/schedule" linkLabel="Full schedule">
            <ul className="grid gap-2">
              {shows.map((show) => {
                const next = nextAirDate(show.id);
                return (
                  <li key={show.id} className="site-card rounded-lg border border-border bg-surface p-3">
                    <p className="truncate font-display text-sm font-semibold">
                      <Link href={`/shows/${show.slug}`} className="transition-colors hover:text-secondary">
                        {show.name}
                      </Link>
                    </p>
                    <p className="text-xs text-muted tabular-nums">
                      {next ? t("Next: {date}, {time}", { date: formatDate(next, station.timezone, language), time: formatTime(next, station.timezone, language) }) : t("No upcoming dates")}
                      {next && <LocalTime iso={next.toISOString()} timezone={station.timezone} />}
                    </p>
                  </li>
                );
              })}
            </ul>
          </RailSection>
        )}
      </PageBody>
    </>
  );
}

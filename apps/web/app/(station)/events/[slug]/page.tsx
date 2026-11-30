import { Button, Card } from "@auvyra/ui";
import { ArrowLeft, ArrowUpRight, CalendarPlus, Clock3, MapPin } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Countdown } from "@/components/station/community";
import { JsonLd } from "@/components/station/json-ld";
import { PageBody } from "@/components/station/sections";
import { loadEvent } from "@/lib/events";
import { formatDate, formatTime } from "@/lib/format";
import { getPublicSite } from "@/lib/public-site";
import { getI18n } from "@/lib/i18n/server";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { data } = await loadEvent((await params).slug);
  return { title: data.title, description: data.summary || undefined, openGraph: { images: data.imageUrl ? [data.imageUrl] : undefined } };
}

export default async function EventPage({ params }: Props) {
  const { t, language } = await getI18n();
  const { slug } = await params;
  const { data } = await loadEvent(slug);
  const { station } = await getPublicSite();
  const starts = new Date(data.startsAt);
  const ends = data.endsAt ? new Date(data.endsAt) : null;
  const structured = {
    "@context": "https://schema.org",
    "@type": "Event",
    name: data.title,
    startDate: data.startsAt,
    endDate: data.endsAt ?? undefined,
    description: data.summary || undefined,
    image: data.imageUrl || undefined,
    location: data.location ? { "@type": "Place", name: data.location } : undefined,
    organizer: { "@type": "Organization", name: station.name },
  };

  return (
    <PageBody className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <JsonLd data={structured} />
      <article className="min-w-0">
        <Link href="/events" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" /> All events
        </Link>
        {data.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={data.imageUrl} alt="" className="mb-5 max-h-96 w-full rounded-xl object-cover" />
        )}
        <h1 className="font-display text-4xl font-semibold tracking-tight wrap-anywhere">{data.title}</h1>
        {data.summary && <p className="mt-2 text-lg text-muted">{data.summary}</p>}
        {data.description && <p className="mt-4 whitespace-pre-line text-muted">{data.description}</p>}
      </article>
      <aside className="grid content-start gap-4">
        <Card className="grid gap-3 p-5">
          <p className="flex items-start gap-2 text-sm">
            <Clock3 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              {formatDate(starts, station.timezone, language)}, {formatTime(starts, station.timezone, language)}
              {ends && ` ${t("to {time}", { time: formatTime(ends, station.timezone, language) })}`}
            </span>
          </p>
          {data.location && (
            <p className="flex items-start gap-2 text-sm">
              <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" /> {data.location}
            </p>
          )}
          <Countdown target={data.startsAt} />
          {data.ticketUrl && (
            <Button asChild>
              <a href={data.ticketUrl} rel="noopener noreferrer">
                {data.ticketLabel || t("Get tickets")} <ArrowUpRight aria-hidden="true" />
              </a>
            </Button>
          )}
          <Button asChild variant="secondary">
            <a href={`/events/${slug}/calendar.ics`}>
              <CalendarPlus aria-hidden="true" /> {t("Add to calendar")}
            </a>
          </Button>
        </Card>
      </aside>
    </PageBody>
  );
}

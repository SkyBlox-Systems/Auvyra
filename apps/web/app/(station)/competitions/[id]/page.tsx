import { Badge, Card } from "@auvyra/ui";
import { ArrowLeft, Clock3, Trophy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { CompetitionEntryForm, Countdown } from "@/components/station/community";
import { PageBody } from "@/components/station/sections";
import { formatDate, formatTime } from "@/lib/format";
import { getPublicSite } from "@/lib/public-site";
import { competitionData } from "@/lib/services/community";
import { getI18n } from "@/lib/i18n/server";

interface Props {
  params: Promise<{ id: string }>;
}

const loadCompetition = cache(async (id: string) => {
  const { db, station, config } = await getPublicSite();
  if (!config.features.competitions) notFound();
  const record = await db.records.findById(id);
  const data = record ? competitionData(record) : null;
  if (!record || !data || record.stationId !== station.id || record.kind !== "competition" || record.status === "draft") notFound();
  return { record, data };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { data } = await loadCompetition((await params).id);
  return { title: data.title, description: data.summary || undefined };
}

export default async function CompetitionPage({ params }: Props) {
  const { t, language } = await getI18n();
  const { record, data } = await loadCompetition((await params).id);
  const { station } = await getPublicSite();
  const closesAt = data.closesAt ? new Date(data.closesAt) : null;
  const open = record.status === "open" && (!closesAt || closesAt > new Date());

  return (
    <PageBody className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <article className="min-w-0">
        <Link href="/competitions" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" /> All competitions
        </Link>
        {data.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={data.imageUrl} alt="" className="mb-5 max-h-96 w-full rounded-xl object-cover" />
        )}
        <h1 className="font-display text-4xl font-semibold tracking-tight wrap-anywhere">{data.title}</h1>
        {data.summary && <p className="mt-2 text-lg text-muted">{data.summary}</p>}
        {data.prize && (
          <p className="mt-4 flex items-center gap-2 font-medium">
            <Trophy className="size-5 text-primary" aria-hidden="true" /> {data.prize}
          </p>
        )}
        {data.description && <p className="mt-4 whitespace-pre-line text-muted">{data.description}</p>}
        {data.rules && (
          <details className="mt-6 text-sm">
            <summary className="cursor-pointer font-medium">{t("Rules")}</summary>
            <p className="mt-2 whitespace-pre-line text-muted">{data.rules}</p>
          </details>
        )}
      </article>
      <aside className="grid content-start gap-4">
        {open ? (
          <>
            {closesAt && (
              <Card className="grid gap-2 p-4">
                <p className="flex items-center gap-2 text-sm text-muted">
                  <Clock3 className="size-4" aria-hidden="true" /> {t("Closes {date}, {time}", { date: formatDate(closesAt, station.timezone, language), time: formatTime(closesAt, station.timezone, language) })}
                </p>
                <Countdown target={closesAt.toISOString()} doneText={t("This competition has closed.")} />
              </Card>
            )}
            <Card className="p-5">
              <h2 className="mb-3 font-display text-lg font-semibold tracking-tight">{t("Enter now")}</h2>
              <CompetitionEntryForm id={record.id} question={data.question} />
            </Card>
          </>
        ) : (
          <Card className="grid gap-2 p-5">
            <Badge className="w-fit">{t("Closed")}</Badge>
            {data.winners.length > 0 ? (
              <p>
                {data.winners.length === 1 ? t("Winner") : t("Winners")}: <strong>{data.winners.map((winner) => winner.name).join(", ")}</strong>
              </p>
            ) : (
              <p className="text-sm text-muted">{t("This competition has closed. Thanks for entering.")}</p>
            )}
          </Card>
        )}
      </aside>
    </PageBody>
  );
}

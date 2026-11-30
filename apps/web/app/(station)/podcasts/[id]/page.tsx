import { Badge, Button } from "@auvyra/ui";
import { ArrowLeft, Rss } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { EmptyNote, PageBody } from "@/components/station/sections";
import { getPodcastEpisodes, getPodcasts } from "@/lib/azuracast";
import { formatDate } from "@/lib/format";
import { getPublicSite } from "@/lib/public-site";
import { getI18n } from "@/lib/i18n/server";

interface Props {
  params: Promise<{ id: string }>;
}

const loadPodcast = cache(async (id: string) => {
  const { station, config } = await getPublicSite();
  if (!config.features.podcasts) notFound();
  const podcast = (await getPodcasts(station.id)).find((item) => item.id === id);
  if (!podcast) notFound();
  return podcast;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const podcast = await loadPodcast((await params).id);
  return { title: podcast.title, description: podcast.description_short ?? undefined };
}

export default async function PodcastPage({ params }: Props) {
  const { t, language } = await getI18n();
  const podcast = await loadPodcast((await params).id);
  const { station } = await getPublicSite();
  const episodes = await getPodcastEpisodes(station.id, podcast.id);

  return (
    <PageBody className="grid gap-8 md:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="grid content-start gap-3">
        {podcast.art && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={podcast.art} alt="" className="aspect-square w-full rounded-xl object-cover" />
        )}
        {podcast.links.public_feed && (
          <Button asChild variant="secondary">
            <a href={podcast.links.public_feed}>
              <Rss aria-hidden="true" /> {t("Subscribe")}
            </a>
          </Button>
        )}
      </aside>
      <div className="min-w-0">
        <Link href="/podcasts" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" /> {t("All podcasts")}
        </Link>
        <h1 className="font-display text-4xl font-semibold tracking-tight wrap-anywhere">{podcast.title}</h1>
        {podcast.author && <p className="mt-1 text-muted">{podcast.author}</p>}
        {podcast.description && <p className="mt-3 whitespace-pre-line text-muted">{podcast.description}</p>}
        <h2 className="mt-8 mb-3 font-display text-xl font-semibold tracking-tight">{t("Episodes")}</h2>
        {episodes.length === 0 ? (
          <EmptyNote>No episodes yet.</EmptyNote>
        ) : (
          <ol className="grid gap-3">
            {episodes.map((episode) => {
              const published = episode.publish_at ?? episode.created_at;
              return (
                <li key={episode.id} className="site-card grid gap-2 rounded-lg border border-border bg-surface p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="min-w-0 flex-1 font-medium">{episode.title}</h3>
                    {episode.explicit && <Badge>{t("Explicit")}</Badge>}
                  </div>
                  <p className="text-xs text-muted tabular-nums">
                    {published ? formatDate(new Date(published * 1000), station.timezone, language) : ""}
                    {episode.media?.length_text ? ` · ${episode.media.length_text}` : ""}
                  </p>
                  {episode.description && <p className="text-sm whitespace-pre-line text-muted">{episode.description}</p>}
                  {episode.links.download && <audio controls preload="none" src={episode.links.download} className="w-full" aria-label={t("Play {title}", { title: episode.title })} />}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </PageBody>
  );
}

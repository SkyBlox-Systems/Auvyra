import Link from "next/link";
import { notFound } from "next/navigation";
import { PageBlocks } from "@/components/station/blocks";
import { EmptyNote, PageBody, PageHero } from "@/components/station/sections";
import { getPodcasts } from "@/lib/azuracast";
import { getPublicSite, pageMetadata, sitePage } from "@/lib/public-site";

export const generateMetadata = pageMetadata("podcasts", "Podcasts");

export default async function PodcastsPage() {
  const { station, config } = await getPublicSite();
  if (!config.features.podcasts) notFound();
  const settings = sitePage(config, "podcasts");
  const podcasts = await getPodcasts(station.id);

  return (
    <>
      <PageHero eyebrow={station.name} title={settings.title || "Podcasts"} description={settings.description || "Catch up whenever you like."} />
      <PageBlocks blocks={settings.blocks} place="above" />
      <PageBody>
        {podcasts.length === 0 ? (
          <EmptyNote>There are no podcasts yet. Check back soon.</EmptyNote>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {podcasts.map((podcast) => (
              <li key={podcast.id}>
                <Link href={`/podcasts/${podcast.id}`} className="site-card group block h-full overflow-hidden rounded-lg border border-border bg-surface transition-colors hover:border-primary/60">
                  {podcast.art && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={podcast.art} alt="" loading="lazy" className="aspect-square w-full object-cover" />
                  )}
                  <span className="block p-4">
                    <span className="block font-display text-lg font-semibold tracking-tight transition-colors group-hover:text-secondary">{podcast.title}</span>
                    {podcast.author && <span className="block text-sm text-muted">{podcast.author}</span>}
                    <span className="mt-1 block text-xs text-muted tabular-nums">
                      {podcast.episodes} {podcast.episodes === 1 ? "episode" : "episodes"}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </PageBody>
      <PageBlocks blocks={settings.blocks} />
    </>
  );
}

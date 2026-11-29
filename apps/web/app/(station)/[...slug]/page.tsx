import { slugSchema } from "@auvyra/database";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { PageBlocks } from "@/components/station/blocks";
import { ContentArticle, contentMetadata } from "@/components/station/content-article";
import { getPublicSite, isPubliclyVisible } from "@/lib/public-site";
import { pageSettings } from "@/lib/site-config";

interface Props {
  params: Promise<{ slug: string[] }>;
}

/** Custom pages live at the top level, so any other path here is a 404. */
const loadPage = cache(async (segments: string[]) => {
  const [slug] = segments;
  if (segments.length !== 1 || !slugSchema.safeParse(slug).success) notFound();
  const { db, station, preview } = await getPublicSite();
  const page = await db.pages.findBySlug(station.id, slug!);
  // The builder shows drafts, so a new page can be designed before it goes live.
  if (!page || !(preview || isPubliclyVisible(page))) notFound();
  return page;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = await loadPage((await params).slug);
  const { config } = await getPublicSite();
  const settings = pageSettings(config, page.slug);
  return contentMetadata({ ...page, seo: { title: settings.seoTitle || page.seo.title, description: settings.seoDescription || page.seo.description } });
}

export default async function CustomPage({ params }: Props) {
  const page = await loadPage((await params).slug);
  const { station, config } = await getPublicSite();
  const { blocks } = pageSettings(config, page.slug);
  return (
    <>
      <PageBlocks blocks={blocks} place="above" />
      <ContentArticle item={{ ...page, publishedAt: null }} timezone={station.timezone} />
      <PageBlocks blocks={blocks} />
    </>
  );
}

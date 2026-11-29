import { slugSchema } from "@auvyra/database";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { contentMetadata } from "@/components/station/content-article";
import { PostPage } from "@/components/station/post-page";
import { getPublicSite, isPubliclyVisible } from "@/lib/public-site";

interface Props {
  params: Promise<{ slug: string }>;
}

const loadItem = cache(async (slug: string) => {
  if (!slugSchema.safeParse(slug).success) notFound();
  const { db, station } = await getPublicSite();
  const item = await db.articles.findBySlug(station.id, slug);
  if (!item || !isPubliclyVisible(item)) notFound();
  return item;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return contentMetadata(await loadItem((await params).slug));
}

export default async function PublicItemPage({ params }: Props) {
  return <PostPage item={await loadItem((await params).slug)} kind="articles" />;
}

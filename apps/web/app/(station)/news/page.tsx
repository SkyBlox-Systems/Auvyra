import { PostIndex } from "@/components/station/post-index";
import { pageMetadata, type SearchParams } from "@/lib/public-site";

export const generateMetadata = pageMetadata("news", "News");

export default async function PublicNewsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <PostIndex kind="news" params={await searchParams} />;
}

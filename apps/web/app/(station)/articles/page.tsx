import { PostIndex } from "@/components/station/post-index";
import { pageMetadata, type SearchParams } from "@/lib/public-site";

export const generateMetadata = pageMetadata("articles", "Articles");

export default async function PublicArticlesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <PostIndex kind="articles" params={await searchParams} />;
}

import type { Metadata } from "next";
import { ContentListScreen, type ContentSearchParams } from "@/components/dashboard/content-screens";

export const metadata: Metadata = { title: "News" };

export default async function Page({ searchParams }: { searchParams: Promise<ContentSearchParams> }) {
  return <ContentListScreen kind="news" searchParams={await searchParams} />;
}

import type { Metadata } from "next";
import { ContentListScreen, type ContentSearchParams } from "@/components/dashboard/content-screens";

export const metadata: Metadata = { title: "Pages" };

export default async function Page({ searchParams }: { searchParams: Promise<ContentSearchParams> }) {
  return <ContentListScreen kind="pages" searchParams={await searchParams} />;
}

import type { Metadata } from "next";
import { ContentListScreen, type ContentSearchParams } from "@/components/dashboard/content-screens";

export const metadata: Metadata = { title: "Articles" };

export default async function Page({ searchParams }: { searchParams: Promise<ContentSearchParams> }) {
  return <ContentListScreen kind="articles" searchParams={await searchParams} />;
}

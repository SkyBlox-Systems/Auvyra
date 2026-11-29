import type { Metadata } from "next";
import { PreviewContentScreen } from "@/components/dashboard/content-screens";

export const metadata: Metadata = { title: "Preview" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PreviewContentScreen kind="articles" id={(await params).id} />;
}

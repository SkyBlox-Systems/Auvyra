import type { Metadata } from "next";
import { EditContentScreen } from "@/components/dashboard/content-screens";

export const metadata: Metadata = { title: "Edit" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <EditContentScreen kind="articles" id={(await params).id} />;
}

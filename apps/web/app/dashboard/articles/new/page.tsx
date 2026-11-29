import type { Metadata } from "next";
import { NewContentScreen } from "@/components/dashboard/content-screens";

export const metadata: Metadata = { title: "New" };

export default function Page() {
  return <NewContentScreen kind="articles" />;
}

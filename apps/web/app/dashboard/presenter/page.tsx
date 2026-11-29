import type { Metadata } from "next";
import { PresenterDashboard } from "@/components/dashboard/presenter-dashboard";
import { Forbidden } from "@/components/dashboard/states";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";

export const metadata: Metadata = { title: "Presenter Dashboard" };

export default async function PresenterDashboardPage() {
  const { user } = await getDashboardContext();
  if (!can(user.role, "onair.view")) return <Forbidden />;
  return <PresenterDashboard />;
}

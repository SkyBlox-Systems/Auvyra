import { redirect } from "next/navigation";
import { Forbidden } from "@/components/dashboard/states";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";

/** The Site Builder needs the whole window, so it lives outside the dashboard. */
export default async function AppearancePage() {
  const { user } = await getDashboardContext();
  if (!can(user.role, "appearance.manage")) return <Forbidden />;
  redirect("/builder");
}

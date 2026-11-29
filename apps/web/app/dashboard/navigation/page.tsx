import { redirect } from "next/navigation";
import { Forbidden } from "@/components/dashboard/states";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";

/** The menu is part of a site's design, so it is edited and published with the rest of it. */
export default async function NavigationPage() {
  const { user } = await getDashboardContext();
  if (!can(user.role, "appearance.manage")) return <Forbidden />;
  redirect("/builder?tool=menu");
}

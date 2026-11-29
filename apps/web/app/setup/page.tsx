import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { isSetupComplete } from "@/lib/setup";
import { timezoneOptions } from "@/lib/timezones";
import { SetupWizard } from "./setup-wizard";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Set up Auvyra", robots: { index: false } };

export default async function SetupPage() {
  const db = await getDb();

  if ((await db.users.count()) === 0) {
    return <SetupWizard startStep={1} timezones={timezoneOptions()} branding={null} />;
  }

  // The owner already exists, so only they can continue, from after that step.
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "owner" || (await isSetupComplete(db))) redirect("/dashboard");

  const { station } = await getDashboardContext();
  return (
    <SetupWizard
      startStep={6}
      timezones={[]}
      branding={{
        logoUrl: station.branding.logoUrl ?? "",
        primaryColor: station.branding.primaryColor,
        accentColor: station.branding.accentColor,
      }}
    />
  );
}

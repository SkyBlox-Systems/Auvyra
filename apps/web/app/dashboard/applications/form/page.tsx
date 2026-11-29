import type { Metadata } from "next";
import { ApplicationFormEditor } from "@/components/dashboard/application-controls";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { loadApplicationsConfig, positionLabels } from "@/lib/services/applications";

export const metadata: Metadata = { title: "Application form" };

export default async function ApplicationFormPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "applications.review")) return <Forbidden />;
  const config = await loadApplicationsConfig(await getDb(), station.id);
  return (
    <>
      <PageHeader title="Application form" description="This builds the form on your public Join the team page." />
      <ApplicationFormEditor initial={config} positions={positionLabels} />
    </>
  );
}

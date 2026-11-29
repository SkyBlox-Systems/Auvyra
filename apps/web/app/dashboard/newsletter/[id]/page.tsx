import { Card, CardContent } from "@auvyra/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CampaignEditor } from "@/components/dashboard/campaign-editor";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { sanitizeRichText } from "@/lib/sanitize";
import { campaignData, isEmailReady } from "@/lib/services/email";

export const metadata: Metadata = { title: "Newsletter" };

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "community.manage")) return <Forbidden />;
  const { id } = await params;
  const db = await getDb();
  const [subscribers, emailReady] = await Promise.all([db.records.count({ stationId: station.id, kind: "subscriber", status: "subscribed" }), isEmailReady(db, station.id)]);

  if (id === "new") {
    return (
      <>
        <PageHeader title="New newsletter" description={`You have ${subscribers} confirmed ${subscribers === 1 ? "subscriber" : "subscribers"}.`} />
        <CampaignEditor id={null} initial={{ subject: "", html: "" }} subscribers={subscribers} emailReady={emailReady} />
      </>
    );
  }

  const record = await db.records.findById(id).catch(() => null);
  const data = record ? campaignData(record) : null;
  if (!record || !data || record.stationId !== station.id || record.kind !== "campaign") notFound();

  if (record.status !== "draft") {
    return (
      <>
        <PageHeader title={data.subject} description="This has already gone out." />
        <Card className="max-w-3xl">
          <CardContent>
            <div className="prose-docs" dangerouslySetInnerHTML={{ __html: sanitizeRichText(data.html) }} />
          </CardContent>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Edit newsletter" description={`You have ${subscribers} confirmed ${subscribers === 1 ? "subscriber" : "subscribers"}.`} />
      <CampaignEditor id={record.id} initial={{ subject: data.subject, html: data.html }} subscribers={subscribers} emailReady={emailReady} />
    </>
  );
}

import { Badge, Button, Card } from "@auvyra/ui";
import { Mails } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { deleteCampaignAction } from "@/app/dashboard/email-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { EmptyState, Forbidden } from "@/components/dashboard/states";
import { PageHeader, Pager } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { campaignData, campaignProgress } from "@/lib/services/email";

export const metadata: Metadata = { title: "Newsletter" };

export default async function NewsletterPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "community.manage")) return <Forbidden />;
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1);
  const db = await getDb();
  const result = await db.records.list({ stationId: station.id, kind: "campaign" }, { page, perPage: 20 });
  const rows = await Promise.all(result.items.map(async (record) => ({ record, data: campaignData(record), progress: record.status === "sending" ? await campaignProgress(db, record) : null })));

  return (
    <>
      <PageHeader
        title="Newsletter"
        description="Write to your subscribers. Every email has an unsubscribe link, and sending is paced to suit your mail provider."
        action={
          <Button asChild>
            <Link href="/dashboard/newsletter/new">New newsletter</Link>
          </Button>
        }
      />
      {rows.length === 0 ? (
        <Card className="p-5">
          <EmptyState icon={Mails} title="Nothing written yet">
            Newsletters you write appear here.
          </EmptyState>
        </Card>
      ) : (
        <ul className="grid gap-3">
          {rows.map(({ record, data, progress }) => (
            <li key={record.id}>
              <Card className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1 basis-56">
                  <Link href={`/dashboard/newsletter/${record.id}`} className="block truncate font-medium hover:text-secondary">
                    {data?.subject ?? "Unreadable newsletter"}
                  </Link>
                  <p className="text-xs text-muted tabular-nums">
                    {progress && `${progress.sent} sent, ${progress.queued} to go`}
                    {record.status === "sent" && data?.sentAt && `Sent ${formatDate(new Date(data.sentAt), station.timezone)} to ${data.sentCount} ${data.sentCount === 1 ? "person" : "people"}${data.failedCount ? `, ${data.failedCount} failed` : ""}`}
                    {record.status === "draft" && "Draft"}
                  </p>
                </div>
                <Badge variant={record.status === "sent" ? "success" : "default"}>{record.status === "sent" ? "Sent" : record.status === "sending" ? "Sending" : "Draft"}</Badge>
                <ActionButton variant="ghost" confirm="Delete this?" action={deleteCampaignAction.bind(null, record.id)}>
                  Delete
                </ActionButton>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Pager page={result.page} totalPages={result.totalPages} href={(next) => `/dashboard/newsletter?page=${next}`} />
    </>
  );
}

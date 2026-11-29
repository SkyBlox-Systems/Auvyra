import { Badge, Button, Card } from "@auvyra/ui";
import { Vote } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { deleteRecordAction, setRecordStatusAction } from "@/app/dashboard/community-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { EmptyState, Forbidden } from "@/components/dashboard/states";
import { PageHeader, Pager } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { pollData } from "@/lib/services/community";

export const metadata: Metadata = { title: "Polls" };

const STATUS_LABELS: Record<string, string> = { draft: "Draft", open: "Open", closed: "Closed" };

export default async function PollsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "community.manage")) return <Forbidden />;
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1);
  const db = await getDb();
  const result = await db.records.list({ stationId: station.id, kind: "poll" }, { page, perPage: 20 });
  const rows = await Promise.all(result.items.map(async (record) => ({ record, data: pollData(record), votes: await db.records.count({ stationId: station.id, kind: "poll_vote", parentId: record.id }) })));

  return (
    <>
      <PageHeader
        title="Polls"
        description="Ask your listeners a question. An open poll appears on your website straight away."
        action={
          <Button asChild>
            <Link href="/dashboard/polls/new">New poll</Link>
          </Button>
        }
      />
      {rows.length === 0 ? (
        <Card className="p-5">
          <EmptyState icon={Vote} title="No polls yet">
            Polls you create appear here, with their results.
          </EmptyState>
        </Card>
      ) : (
        <ul className="grid gap-3">
          {rows.map(({ record, data, votes }) => (
            <li key={record.id}>
              <Card className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1 basis-56">
                  <Link href={`/dashboard/polls/${record.id}`} className="block truncate font-medium hover:text-secondary">
                    {data?.question ?? "Unreadable poll"}
                  </Link>
                  <p className="text-xs text-muted tabular-nums">
                    {votes} {votes === 1 ? "vote" : "votes"}
                  </p>
                </div>
                <Badge variant={record.status === "open" ? "success" : "default"}>{STATUS_LABELS[record.status] ?? record.status}</Badge>
                {record.status !== "open" && <ActionButton action={setRecordStatusAction.bind(null, "poll", record.id, "open")}>Open</ActionButton>}
                {record.status === "open" && <ActionButton action={setRecordStatusAction.bind(null, "poll", record.id, "closed")}>Close</ActionButton>}
                <ActionButton variant="ghost" confirm="Delete it and its votes?" action={deleteRecordAction.bind(null, "poll", record.id)}>
                  Delete
                </ActionButton>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Pager page={result.page} totalPages={result.totalPages} href={(next) => `/dashboard/polls?page=${next}`} />
    </>
  );
}

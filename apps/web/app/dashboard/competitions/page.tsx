import { Badge, Button, Card } from "@auvyra/ui";
import { Trophy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { deleteRecordAction, setRecordStatusAction } from "@/app/dashboard/community-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { EmptyState, Forbidden } from "@/components/dashboard/states";
import { PageHeader, Pager } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { competitionData } from "@/lib/services/community";

export const metadata: Metadata = { title: "Competitions" };

const STATUS_LABELS: Record<string, string> = { draft: "Draft", open: "Open", closed: "Closed" };

export default async function CompetitionsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "community.manage")) return <Forbidden />;
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1);
  const db = await getDb();
  const result = await db.records.list({ stationId: station.id, kind: "competition" }, { page, perPage: 20 });
  const rows = await Promise.all(result.items.map(async (record) => ({ record, data: competitionData(record), entries: await db.records.count({ stationId: station.id, kind: "competition_entry", parentId: record.id }) })));

  return (
    <>
      <PageHeader
        title="Competitions"
        description="Run a giveaway, take entries through your website and draw a winner at random."
        action={
          <Button asChild>
            <Link href="/dashboard/competitions/new">New competition</Link>
          </Button>
        }
      />
      {rows.length === 0 ? (
        <Card className="p-5">
          <EmptyState icon={Trophy} title="No competitions yet">
            Competitions you create appear here, with their entries.
          </EmptyState>
        </Card>
      ) : (
        <ul className="grid gap-3">
          {rows.map(({ record, data, entries }) => (
            <li key={record.id}>
              <Card className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1 basis-56">
                  <Link href={`/dashboard/competitions/${record.id}`} className="block truncate font-medium hover:text-secondary">
                    {data?.title ?? "Unreadable competition"}
                  </Link>
                  <p className="text-xs text-muted tabular-nums">
                    {entries} {entries === 1 ? "entry" : "entries"}
                  </p>
                </div>
                <Badge variant={record.status === "open" ? "success" : "default"}>{STATUS_LABELS[record.status] ?? record.status}</Badge>
                {record.status !== "open" && <ActionButton action={setRecordStatusAction.bind(null, "competition", record.id, "open")}>Open</ActionButton>}
                {record.status === "open" && <ActionButton action={setRecordStatusAction.bind(null, "competition", record.id, "closed")}>Close</ActionButton>}
                <ActionButton variant="ghost" confirm="Delete it and its entries?" action={deleteRecordAction.bind(null, "competition", record.id)}>
                  Delete
                </ActionButton>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Pager page={result.page} totalPages={result.totalPages} href={(next) => `/dashboard/competitions?page=${next}`} />
    </>
  );
}

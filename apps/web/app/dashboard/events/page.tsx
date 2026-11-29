import { Badge, Button, Card } from "@auvyra/ui";
import { Ticket } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { deleteRecordAction, setRecordStatusAction } from "@/app/dashboard/community-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { EmptyState, Forbidden } from "@/components/dashboard/states";
import { PageHeader, Pager } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { formatDate, formatTime } from "@/lib/format";
import { eventData } from "@/lib/services/community";

export const metadata: Metadata = { title: "Events" };

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "community.manage")) return <Forbidden />;
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1);
  const db = await getDb();
  const result = await db.records.list({ stationId: station.id, kind: "event" }, { page, perPage: 20 });

  return (
    <>
      <PageHeader
        title="Events"
        description="Gigs, roadshows and meet-ups. Published events appear on your website with a calendar link."
        action={
          <Button asChild>
            <Link href="/dashboard/events/new">New event</Link>
          </Button>
        }
      />
      {result.items.length === 0 ? (
        <Card className="p-5">
          <EmptyState icon={Ticket} title="No events yet">
            Events you create appear here.
          </EmptyState>
        </Card>
      ) : (
        <ul className="grid gap-3">
          {result.items.map((record) => {
            const data = eventData(record);
            const starts = data ? new Date(data.startsAt) : null;
            return (
              <li key={record.id}>
                <Card className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1 basis-56">
                    <Link href={`/dashboard/events/${record.id}`} className="block truncate font-medium hover:text-secondary">
                      {data?.title ?? "Unreadable event"}
                    </Link>
                    {starts && (
                      <p className="truncate text-xs text-muted tabular-nums">
                        {formatDate(starts, station.timezone)}, {formatTime(starts, station.timezone)}
                        {data?.location && ` · ${data.location}`}
                      </p>
                    )}
                  </div>
                  <Badge variant={record.status === "published" ? "success" : "default"}>{record.status === "published" ? "Published" : "Draft"}</Badge>
                  {record.status === "draft" ? (
                    <ActionButton action={setRecordStatusAction.bind(null, "event", record.id, "published")}>Publish</ActionButton>
                  ) : (
                    <ActionButton action={setRecordStatusAction.bind(null, "event", record.id, "draft")}>Unpublish</ActionButton>
                  )}
                  <ActionButton variant="ghost" confirm="Delete this event?" action={deleteRecordAction.bind(null, "event", record.id)}>
                    Delete
                  </ActionButton>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      <Pager page={result.page} totalPages={result.totalPages} href={(next) => `/dashboard/events?page=${next}`} />
    </>
  );
}

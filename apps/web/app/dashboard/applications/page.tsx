import { Badge, Button, Card, cn } from "@auvyra/ui";
import { applicationStatusSchema } from "@auvyra/database";
import { Inbox, Settings2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, Forbidden } from "@/components/dashboard/states";
import { PageHeader, Pager } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { positionLabels } from "@/lib/services/applications";

export const metadata: Metadata = { title: "Applications" };

const FILTERS = [
  { label: "New", value: "new" },
  { label: "Reviewing", value: "reviewing" },
  { label: "Accepted", value: "accepted" },
  { label: "Rejected", value: "rejected" },
] as const;

export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "applications.review")) return <Forbidden />;

  const params = await searchParams;
  const status = applicationStatusSchema.safeParse(params.status).data ?? "new";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const db = await getDb();
  const result = await db.applications.list({ stationId: station.id, status }, { page, perPage: 20 });

  return (
    <>
      <PageHeader
        title="Applications"
        description="People applying through your Join the team page."
        action={
          <Button asChild variant="secondary">
            <Link href="/dashboard/applications/form">
              <Settings2 aria-hidden="true" /> Edit form
            </Link>
          </Button>
        }
      />
      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-1">
        {FILTERS.map((filter) => (
          <Link
            key={filter.value}
            href={`/dashboard/applications?status=${filter.value}`}
            aria-current={status === filter.value ? "page" : undefined}
            className={cn("rounded-md px-3 py-1.5 text-sm transition-colors", status === filter.value ? "bg-primary/15 text-foreground" : "text-muted hover:text-foreground")}
          >
            {filter.label}
          </Link>
        ))}
      </nav>
      {result.items.length === 0 ? (
        <Card className="p-5">
          <EmptyState icon={Inbox} title="Nothing here">
            Open some positions under Edit form to start receiving applications.
          </EmptyState>
        </Card>
      ) : (
        <Card className="divide-y divide-border">
          {result.items.map((application) => (
            <Link key={application.id} href={`/dashboard/applications/${application.id}`} className="flex items-center gap-3 p-4 transition-colors hover:bg-elevated">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{application.applicantName}</p>
                <p className="truncate text-xs text-muted">{formatDate(application.createdAt, station.timezone)}</p>
              </div>
              <Badge>{positionLabels[application.position]}</Badge>
            </Link>
          ))}
        </Card>
      )}
      <Pager page={result.page} totalPages={result.totalPages} href={(next) => `/dashboard/applications?status=${status}&page=${next}`} />
    </>
  );
}

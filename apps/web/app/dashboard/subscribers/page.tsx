import { Badge, Button, Card } from "@auvyra/ui";
import { Download, Mail } from "lucide-react";
import type { Metadata } from "next";
import { removeSubscriberAction } from "@/app/dashboard/community-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { EmptyState, Forbidden } from "@/components/dashboard/states";
import { PageHeader, Pager } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { subscriberData } from "@/lib/services/community";

export const metadata: Metadata = { title: "Subscribers" };

export default async function SubscribersPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "community.manage")) return <Forbidden />;
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1);
  const result = await (await getDb()).records.list({ stationId: station.id, kind: "subscriber" }, { page, perPage: 25 });

  return (
    <>
      <PageHeader
        title="Subscribers"
        description="People who signed up on your website. Write to them under Newsletter, or export the list for another mail service."
        action={
          result.total > 0 && (
            <Button asChild variant="secondary">
              <a href="/api/dashboard/subscribers" download>
                <Download aria-hidden="true" /> Export CSV
              </a>
            </Button>
          )
        }
      />
      {result.items.length === 0 ? (
        <Card className="p-5">
          <EmptyState icon={Mail} title="No subscribers yet">
            Turn on the newsletter under Features in the Site Builder, then add the sign-up form to a page.
          </EmptyState>
        </Card>
      ) : (
        <ul className="grid gap-2">
          {result.items.map((record) => {
            const data = subscriberData(record);
            return (
              <li key={record.id}>
                <Card className="flex flex-wrap items-center gap-3 p-3">
                  <p className="min-w-0 flex-1 basis-56 truncate text-sm font-medium">{data?.email ?? "Unreadable address"}</p>
                  {record.status === "pending" && <Badge variant="warning">Not confirmed yet</Badge>}
                  <p className="text-xs text-muted tabular-nums">Signed up {formatDate(record.createdAt, station.timezone)}</p>
                  <ActionButton variant="ghost" confirm="Remove this person?" action={removeSubscriberAction.bind(null, record.id)}>
                    Remove
                  </ActionButton>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      <Pager page={result.page} totalPages={result.totalPages} href={(next) => `/dashboard/subscribers?page=${next}`} />
    </>
  );
}

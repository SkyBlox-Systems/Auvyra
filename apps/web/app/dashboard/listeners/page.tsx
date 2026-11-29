import { Badge, Card } from "@auvyra/ui";
import { UserRound } from "lucide-react";
import type { Metadata } from "next";
import { removeListenerAction, setListenerStatusAction } from "@/app/dashboard/email-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { EmptyState, Forbidden } from "@/components/dashboard/states";
import { PageHeader, Pager } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { listenerFromRecord } from "@/lib/services/accounts";

export const metadata: Metadata = { title: "Listeners" };

export default async function ListenersPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "community.manage")) return <Forbidden />;
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1);
  const result = await (await getDb()).records.list({ stationId: station.id, kind: "listener" }, { page, perPage: 25 });

  return (
    <>
      <PageHeader title="Listeners" description="People with an account on your website. These hold personal data, and none of them can reach this dashboard." />
      {result.items.length === 0 ? (
        <Card className="p-5">
          <EmptyState icon={UserRound} title="No listener accounts yet">
            Turn on Listener accounts under Features in the Site Builder, and listeners can sign up.
          </EmptyState>
        </Card>
      ) : (
        <ul className="grid gap-2">
          {result.items.map((record) => {
            const listener = listenerFromRecord(record);
            if (!listener) return null;
            return (
              <li key={record.id}>
                <Card className="flex flex-wrap items-center gap-3 p-3">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="truncate text-sm font-medium">{listener.name}</p>
                    <p className="truncate text-xs text-muted">
                      {listener.email} · Joined {formatDate(listener.createdAt, station.timezone)}
                    </p>
                  </div>
                  {!listener.verified && <Badge variant="warning">Email not confirmed</Badge>}
                  {listener.status === "disabled" && <Badge variant="danger">Closed</Badge>}
                  <ActionButton variant="ghost" action={setListenerStatusAction.bind(null, record.id, listener.status === "disabled" ? "active" : "disabled")}>
                    {listener.status === "disabled" ? "Reopen" : "Close"}
                  </ActionButton>
                  <ActionButton variant="ghost" confirm="Delete this account?" action={removeListenerAction.bind(null, record.id)}>
                    Delete
                  </ActionButton>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      <Pager page={result.page} totalPages={result.totalPages} href={(next) => `/dashboard/listeners?page=${next}`} />
    </>
  );
}

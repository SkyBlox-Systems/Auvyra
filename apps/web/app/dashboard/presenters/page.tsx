import { Badge, Button, Card } from "@auvyra/ui";
import { Mic2, UserPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";

export const metadata: Metadata = { title: "Presenters" };

const statusBadges = {
  active: { label: "Active", variant: "success" },
  hiatus: { label: "On hiatus", variant: "warning" },
  inactive: { label: "Inactive", variant: "default" },
} as const;

export default async function PresentersPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "station.view")) return <Forbidden />;
  const db = await getDb();
  const canManage = can(user.role, "presenters.manage");
  const { items: presenters } = await db.presenters.list({ stationId: station.id }, { perPage: 100 });
  const items = canManage ? presenters : presenters.filter((presenter) => presenter.status !== "inactive");

  return (
    <>
      <PageHeader
        title="Presenters"
        action={
          canManage && (
            <Button asChild>
              <Link href="/dashboard/presenters/new">
                <UserPlus aria-hidden="true" /> Add presenter
              </Link>
            </Button>
          )
        }
      />
      {items.length === 0 ? (
        <Card className="p-5">
          <EmptyState icon={Mic2} title="No presenters yet">
            {canManage ? "Add your on-air team, then assign them to shows on the schedule." : "Your on-air team appears here."}
          </EmptyState>
        </Card>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((presenter) => {
            const badge = statusBadges[presenter.status];
            const inner = (
              <>
                {presenter.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={presenter.photoUrl} alt="" className="size-12 rounded-full object-cover" />
                ) : (
                  <span className="grid size-12 shrink-0 place-items-center rounded-full bg-primary/15 font-display font-semibold text-secondary">
                    {presenter.name.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{presenter.name}</p>
                  <Badge variant={badge.variant} className="mt-1">
                    {badge.label}
                  </Badge>
                </div>
              </>
            );
            return (
              <li key={presenter.id}>
                {canManage ? (
                  <Link
                    href={`/dashboard/presenters/${presenter.id}`}
                    className="flex items-center gap-3 rounded-lg border border-border bg-surface p-4 transition-colors hover:border-secondary/50"
                  >
                    {inner}
                  </Link>
                ) : (
                  <div className="flex items-center gap-3 rounded-lg border border-border bg-surface p-4">{inner}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

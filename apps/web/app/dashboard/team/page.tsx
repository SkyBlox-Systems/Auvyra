import { Badge, Card } from "@auvyra/ui";
import type { Metadata } from "next";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";

export const metadata: Metadata = { title: "Team Members" };

const roleNotes: Record<string, string> = {
  owner: "Full control",
  administrator: "Runs the station and its team",
  editor: "Publishes content",
  writer: "Writes news and articles",
  presenter: "Presents shows",
  viewer: "Read-only access",
};

export default async function TeamPage() {
  const { user: me } = await getDashboardContext();
  if (!can(me.role, "station.view")) return <Forbidden />;
  const db = await getDb();
  const { items: users } = await db.users.list({ perPage: 100 });

  return (
    <>
      <PageHeader title="Team Members" description="Everyone with access to this dashboard." />
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {users
          .filter((user) => user.status === "active")
          .map((user) => (
            <li key={user.id}>
              <Card className="flex items-center gap-3 p-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/15 text-sm font-semibold text-secondary">
                  {user.name.slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{user.name}</p>
                  <p className="truncate text-xs text-muted">{roleNotes[user.role]}</p>
                </div>
                <Badge className="capitalize">{user.role}</Badge>
              </Card>
            </li>
          ))}
      </ul>
    </>
  );
}

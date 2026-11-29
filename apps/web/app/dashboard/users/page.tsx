import type { Metadata } from "next";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { UsersManager } from "@/components/dashboard/users-manager";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { formatRelative } from "@/lib/format";
import { hasTwoFactor } from "@/lib/services/two-factor";
import { assignableRoles } from "@/lib/services/users";

export const metadata: Metadata = { title: "User Management" };

export default async function UsersPage() {
  const { user } = await getDashboardContext();
  if (!can(user.role, "users.manage")) return <Forbidden />;
  const db = await getDb();
  const { items } = await db.users.list({ perPage: 100 });
  const roles = assignableRoles(user.role);
  const twoFactor = await Promise.all(items.map((item) => hasTwoFactor(db, item.id)));

  return (
    <>
      <PageHeader title="User Management" description="Auvyra does not send email, so you give each person their temporary password yourself." />
      <UsersManager
        roles={roles}
        users={items.map((item, index) => ({
          twoFactor: twoFactor[index] ?? false,
          id: item.id,
          name: item.name,
          email: item.email,
          role: item.role,
          status: item.status,
          lastLogin: item.lastLoginAt ? formatRelative(item.lastLoginAt) : "never",
          isYou: item.id === user.id,
          manageable: item.id !== user.id && (user.role === "owner" || roles.includes(item.role)),
        }))}
      />
    </>
  );
}

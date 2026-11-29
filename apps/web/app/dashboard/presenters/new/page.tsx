import type { Metadata } from "next";
import { PresenterForm } from "@/components/dashboard/presenter-form";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";

export const metadata: Metadata = { title: "Add presenter" };

export default async function NewPresenterPage() {
  const { user } = await getDashboardContext();
  if (!can(user.role, "presenters.manage")) return <Forbidden />;
  const { items: users } = await (await getDb()).users.list({ perPage: 100 });

  return (
    <>
      <PageHeader title="Add presenter" />
      <PresenterForm
        accounts={users.filter((account) => account.status === "active").map(({ id, name }) => ({ id, name }))}
        initial={{ id: null, name: "", photoUrl: "", bio: "", socialLinks: [], status: "active", userId: "", djNames: "" }}
      />
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { ImportForm } from "@/components/dashboard/import-form";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";

export const metadata: Metadata = { title: "Import" };

export default async function ImportPage() {
  const { user } = await getDashboardContext();
  if (!can(user.role, "system.manage")) return <Forbidden />;

  return (
    <>
      <PageHeader
        title="Import"
        description={
          <>
            Moving from another dashboard? Bring your presenters, shows, news, pages and newsletter subscribers across. Moving from another Auvyra
            server instead? Use{" "}
            <Link href="/dashboard/system" className="text-secondary underline underline-offset-2">
              export and import in System Settings
            </Link>
            .
          </>
        }
      />
      <ImportForm />
    </>
  );
}

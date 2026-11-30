import { Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import type { Metadata } from "next";
import { forgetStorageAction, moveUploadsAction } from "@/app/dashboard/storage-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { Forbidden } from "@/components/dashboard/states";
import { StorageForm } from "@/components/dashboard/storage-form";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { loadStorageView } from "@/lib/services/storage";

export const metadata: Metadata = { title: "Storage" };

/** S3-compatible storage for the Media Library and for copies of backups. Owners only. */
export default async function StoragePage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "system.manage")) return <Forbidden />;
  const storage = await loadStorageView(await getDb(), station.id);
  const saved = storage.hasSecret && storage.bucket !== "";

  return (
    <>
      <PageHeader
        title="Storage"
        description="Keep the Media Library's pictures, and a copy of each backup, in S3-compatible storage: AWS S3, Cloudflare R2, Backblaze B2, Wasabi, DigitalOcean Spaces, MinIO and others."
      />
      <StorageForm initial={storage} />
      {saved && (
        <Card className="mt-4 max-w-3xl">
          <CardHeader>
            <CardTitle>Pictures already on the server</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <p className="text-muted">
              Pictures uploaded before you switched the bucket on are still on this server, and keep working from there. Move them to free the space.
              Each one is only removed from the server once the bucket has it.
            </p>
            <div>
              <ActionButton action={moveUploadsAction}>Move them to the bucket</ActionButton>
            </div>
          </CardContent>
        </Card>
      )}
      {saved && (
        <Card className="mt-4 max-w-3xl">
          <CardHeader>
            <CardTitle>Stop using the bucket</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <p className="text-muted">
              Forgets the keys. Nothing new goes to the bucket, and nothing in it is deleted. Pictures that are only in the bucket can&apos;t be shown
              without the keys, so add them back if you need those pictures.
            </p>
            <div>
              <ActionButton action={forgetStorageAction} confirm="Click again to forget the keys">
                Forget the keys
              </ActionButton>
            </div>
          </CardContent>
        </Card>
      )}
    </>
  );
}

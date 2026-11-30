import { Card } from "@auvyra/ui";
import { Images } from "lucide-react";
import type { Metadata } from "next";
import { MediaLibrary } from "@/components/dashboard/media-library";
import { EmptyState } from "@/components/dashboard/states";
import { PageHeader, Pager } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { mediaStorage } from "@/lib/services/media";

export const metadata: Metadata = { title: "Media Library" };

export default async function MediaPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { user, station } = await getDashboardContext();
  const db = await getDb();
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1);
  const [result, storage] = await Promise.all([db.mediaAssets.list(station.id, { page, perPage: 24 }), mediaStorage(db, station.id)]);
  const base = getEnv().APP_URL.replace(/\/$/, "");
  const canUpload = can(user.role, "content.write");
  const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(bytes < 10 * 1024 ** 3 ? 1 : 0)} GB`;
  const full = storage.limitBytes !== null && storage.usedBytes >= storage.limitBytes;

  return (
    <>
      <PageHeader title="Media Library" description="Upload an image, then paste its URL into any image field." />
      <p role={full ? "alert" : undefined} className={full ? "mb-4 text-sm text-danger" : "mb-4 text-sm text-muted"} data-testid="media-storage">
        {storage.limitBytes === null
          ? `Using ${gb(storage.usedBytes)}. There's no limit on space for uploads.`
          : `Using ${gb(storage.usedBytes)} of ${gb(storage.limitBytes)}.${full ? " The library is full: delete pictures you no longer use, or an owner can allow more under System settings." : ""}`}
      </p>
      {result.items.length === 0 && !canUpload ? (
        <Card className="p-5">
          <EmptyState icon={Images} title="No images yet">
            Uploaded images appear here.
          </EmptyState>
        </Card>
      ) : (
        <MediaLibrary
          canUpload={canUpload}
          items={result.items.map((asset) => ({
            id: asset.id,
            fileName: asset.fileName,
            url: `${base}/media/${asset.id}`,
            size: `${Math.max(1, Math.round(asset.sizeBytes / 1024))} KB`,
            canDelete: can(user.role, "content.edit_any") || asset.uploadedBy === user.id,
          }))}
        />
      )}
      <Pager page={result.page} totalPages={result.totalPages} href={(next) => `/dashboard/media?page=${next}`} />
    </>
  );
}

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

export const metadata: Metadata = { title: "Media Library" };

export default async function MediaPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { user, station } = await getDashboardContext();
  const db = await getDb();
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1);
  const result = await db.mediaAssets.list(station.id, { page, perPage: 24 });
  const base = getEnv().APP_URL.replace(/\/$/, "");
  const canUpload = can(user.role, "content.write");

  return (
    <>
      <PageHeader title="Media Library" description="Upload an image, then paste its URL into any image field." />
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

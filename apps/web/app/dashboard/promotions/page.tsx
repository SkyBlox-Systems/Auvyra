import type { Metadata } from "next";
import { PromotionsForm } from "@/components/dashboard/promotions-form";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { formatDate } from "@/lib/format";
import { loadPromotions, promotionsPage } from "@/lib/services/promotions";

export const metadata: Metadata = { title: "Promotions" };

/** The station, and its events and offers, on auvyra.org's promotions page. Owners only. */
export default async function PromotionsPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "system.manage")) return <Forbidden />;
  const promotions = await loadPromotions(await getDb(), station.id);
  const siteUrl = new URL(getEnv().APP_URL).origin;

  return (
    <>
      <PageHeader
        title="Promotions"
        description="Put your station, and its events and offers, on auvyra.org's promotions page, where people looking for Auvyra stations find them. They go live as soon as you save."
      />
      <div className="mb-4 max-w-3xl text-sm text-muted">
        {promotions.problem ? (
          <p className="text-danger">The last save didn&apos;t reach auvyra.org: {promotions.problem}</p>
        ) : promotions.sentAt ? (
          <p>Last sent to auvyra.org on {formatDate(new Date(promotions.sentAt), station.timezone)}.</p>
        ) : (
          <p>Nothing sent yet. Pictures and links have to be on your own website, which must be on https. Social links can go to your pages on the big social networks.</p>
        )}
      </div>
      <PromotionsForm initial={{ listing: promotions.listing, posts: promotions.posts }} siteUrl={siteUrl} pageUrl={promotionsPage(siteUrl)} />
    </>
  );
}

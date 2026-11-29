import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BuilderEditor } from "@/components/builder/editor";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { loadDraft, toBuilderValues } from "@/lib/services/site";
import { loadSiteConfig, normalizeSections } from "@/lib/site-config";

export const metadata: Metadata = { title: "Site Builder", robots: { index: false } };

export const dynamic = "force-dynamic";

export default async function BuilderPage({ searchParams }: { searchParams: Promise<{ tool?: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "appearance.manage")) redirect("/dashboard");
  const db = await getDb();
  const [published, draft, pages] = await Promise.all([loadSiteConfig(db, station.id), loadDraft(db, station.id), db.pages.list({ stationId: station.id }, { perPage: 100 })]);
  const { branding } = station;
  const origin = getEnv().APP_URL.replace(/\/$/, "");
  const site = draft ? { ...published, ...draft.site, homepage: normalizeSections(draft.homepage) } : published;
  const look = draft ? { ...branding, ...draft.branding } : branding;
  const { tool } = await searchParams;

  return (
    <BuilderEditor
      hasDraft={draft !== null}
      customPages={pages.items.map((page) => ({ id: page.id, slug: page.slug, title: page.title, live: page.status === "published" }))}
      startTool={typeof tool === "string" ? tool : undefined}
      embedCode={`<iframe src="${origin}/embed" title="${station.name.replace(/"/g, "&quot;")} player" width="100%" height="88" style="border:0" allow="autoplay"></iframe>`}
      initial={toBuilderValues(site, look)}
    />
  );
}

import type { MetadataRoute } from "next";
import { getDb } from "@/lib/db";
import { isDemo } from "@/lib/demo/mode";
import { loadSystemConfig } from "@/lib/system-config";

export const dynamic = "force-dynamic";

async function allowsIndexing(): Promise<boolean> {
  try {
    const db = await getDb();
    const { items } = await db.stations.list({ perPage: 1 });
    return items[0] ? (await loadSystemConfig(db, items[0].id)).seo.allowIndexing : true;
  } catch {
    return true;
  }
}

export default async function robots(): Promise<MetadataRoute.Robots> {
  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  // The demo is for trying Auvyra, and resets every hour: nothing there is worth indexing.
  if (isDemo() || !(await allowsIndexing())) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/dashboard", "/builder", "/site-preview", "/login", "/setup", "/api"] },
    sitemap: `${base}/sitemap.xml`,
  };
}

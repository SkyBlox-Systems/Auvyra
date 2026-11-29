import { Button } from "@auvyra/ui";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { DashboardShell } from "@/components/dashboard/shell";
import { DemoBanner } from "@/components/demo-banner";
import { isDemo } from "@/lib/demo/mode";
import { getDashboardContext } from "@/lib/auth/guards";
import { loadAnnouncements, showingNow } from "@/lib/announcements";
import { getDb } from "@/lib/db";
import { can } from "@/lib/auth/permissions";
import { KOFI_PAGE, kofiShown } from "@/lib/services/kofi";
import { publicMoveStatus } from "@/lib/services/updates";
import { isSetupComplete } from "@/lib/setup";

export const metadata: Metadata = { title: "Dashboard", robots: { index: false } };

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const { user, station, stations } = await getDashboardContext();
  const db = await getDb();
  const unfinished = user.role === "owner" && !(await isSetupComplete(db));
  // Owners of a private testing station are told, on every page, that it moves to the public build on 30 November.
  const move = can(user.role, "system.manage") ? await publicMoveStatus(db).catch(() => "not-needed" as const) : "not-needed";
  const announcements = showingNow(await loadAnnouncements(db, station.id).catch(() => []), "team");
  const support = (await kofiShown(db)) ? KOFI_PAGE : null;
  return (
    <DashboardShell
      user={{ name: user.name, email: user.email, role: user.role }}
      station={{ id: station.id, name: station.name }}
      stations={stations.map(({ id, name }) => ({ id, name }))}
      support={support}
    >
      {isDemo() && (
        <div className="-mx-4 -mt-4 mb-6 sm:-mx-6 sm:-mt-6">
          <DemoBanner />
        </div>
      )}
      {move !== "not-needed" && (
        <p data-public-move className="mb-4 rounded-lg border border-primary/40 bg-primary/10 px-4 py-3 text-sm">
          Private testing stations move to the public testing build on 30 November: by themselves from 12:00 UTC, or from midnight UTC on the{" "}
          <Link href="/dashboard/updates" className="font-medium underline underline-offset-2">
            Updates
          </Link>{" "}
          page.
        </p>
      )}
      {announcements.map((item) => (
        <p key={item.id} data-announcement className="mb-4 rounded-lg border border-primary/40 bg-primary/10 px-4 py-3 text-sm font-medium">
          {item.href ? (
            <Link href={item.href} className="underline underline-offset-2">
              {item.text}
            </Link>
          ) : (
            item.text
          )}
        </p>
      ))}
      {unfinished && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/40 bg-primary/10 p-4">
          <p className="text-sm">Setup is not finished yet.</p>
          <Button asChild size="sm">
            <Link href="/setup">Continue setup</Link>
          </Button>
        </div>
      )}
      {children}
    </DashboardShell>
  );
}

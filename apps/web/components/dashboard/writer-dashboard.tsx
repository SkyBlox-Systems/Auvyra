import { Badge, Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import { PenLine } from "lucide-react";
import Link from "next/link";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { formatRelative } from "@/lib/format";
import { listStationContent } from "@/lib/services/content";
import { contentLabels, type ContentKind } from "@/lib/services/content-labels";
import { viewsByPost } from "@/lib/services/views";
import { NoticesCard } from "./notices-card";
import { QuickActions } from "./quick-actions";
import { EmptyState } from "./states";

const KINDS: ContentKind[] = ["news", "articles"];

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card className="p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-2 font-display text-4xl font-semibold tracking-tight tabular-nums">{value}</p>
    </Card>
  );
}

export async function WriterDashboard() {
  const { user, station } = await getDashboardContext();
  const db = await getDb();
  const [lists, views] = await Promise.all([
    Promise.all(
      KINDS.map(async (kind) => {
        const [drafts, published] = await Promise.all([
          listStationContent(db, kind, station.id, { status: "draft", authorId: user.id }, 1),
          listStationContent(db, kind, station.id, { status: "published", authorId: user.id }, 1),
        ]);
        return { kind, drafts, published };
      }),
    ),
    viewsByPost(db, station.id, 30),
  ]);
  const reads = lists.flatMap((list) => list.published.items).reduce((sum, item) => sum + (views.get(item.id)?.views ?? 0), 0);
  const drafts = lists
    .flatMap(({ kind, drafts: { items } }) => items.map((item) => ({ kind, item })))
    .toSorted((a, b) => b.item.updatedAt.getTime() - a.item.updatedAt.getTime())
    .slice(0, 8);
  const total = (pick: (list: (typeof lists)[number]) => number) => lists.reduce((sum, list) => sum + pick(list), 0);

  return (
    <>
      <NoticesCard />
      <h1 className="text-2xl font-semibold tracking-tight">Hello, {user.name}</h1>
      <p className="mt-1 text-sm text-muted">Write for {station.name}. An editor publishes your drafts.</p>

      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-3">
        <Stat label="Your drafts" value={total((list) => list.drafts.total)} />
        <Stat label="Your published work" value={total((list) => list.published.total)} />
        <Stat label="Reads in 30 days" value={reads} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.5fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Carry on writing</CardTitle>
          </CardHeader>
          <CardContent>
            {drafts.length === 0 ? (
              <EmptyState icon={PenLine} title="No drafts yet">
                Anything you start appears here until it is published.
              </EmptyState>
            ) : (
              <ul className="grid gap-2">
                {drafts.map(({ kind, item }) => (
                  <li key={item.id} className="flex items-center gap-3 text-sm">
                    <Link href={`/dashboard/${kind}/${item.id}`} className="min-w-0 flex-1 truncate font-medium hover:text-secondary">
                      {item.title}
                    </Link>
                    <Badge className="capitalize">{contentLabels[kind].singular}</Badge>
                    <span className="shrink-0 text-xs text-muted">{formatRelative(item.updatedAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <QuickActions role={user.role} />
      </div>
    </>
  );
}

import { Card, cn } from "@auvyra/ui";
import { MessageCircleHeart } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { deleteRecordAction, setRecordStatusAction } from "@/app/dashboard/community-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { EmptyState, Forbidden } from "@/components/dashboard/states";
import { PageHeader, Pager } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { formatDate, formatTime } from "@/lib/format";
import { commentData, shoutoutData } from "@/lib/services/community";

export const metadata: Metadata = { title: "Shoutouts and comments" };

const KINDS = { shoutout: "Shoutouts", comment: "Comments" };
const STATUSES = { pending: "Waiting", approved: "Approved", hidden: "Hidden" };

type Kind = keyof typeof KINDS;
type Status = keyof typeof STATUSES;

function Tab({ href, active, children }: { href: string; active: boolean; children: string }) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm transition-colors", active ? "bg-primary/15 text-foreground" : "text-muted hover:text-foreground")}>
      {children}
    </Link>
  );
}

export default async function ShoutoutsPage({ searchParams }: { searchParams: Promise<{ kind?: string; status?: string; page?: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "community.moderate")) return <Forbidden />;
  const params = await searchParams;
  const kind: Kind = params.kind === "comment" ? "comment" : "shoutout";
  const status: Status = params.status === "approved" || params.status === "hidden" ? params.status : "pending";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const db = await getDb();
  const result = await db.records.list({ stationId: station.id, kind, status }, { page, perPage: 20 });
  const link = (next: { kind?: Kind; status?: Status; page?: number }) => `/dashboard/shoutouts?kind=${next.kind ?? kind}&status=${next.status ?? status}${next.page ? `&page=${next.page}` : ""}`;

  const rows = await Promise.all(
    result.items.map(async (record) => {
      const shoutout = kind === "shoutout" ? shoutoutData(record) : null;
      const comment = kind === "comment" ? commentData(record) : null;
      const postKind = record.value === "articles" ? "articles" : "news";
      const post = comment && record.parentId ? await db[postKind].findById(record.parentId) : null;
      return { record, name: shoutout?.name ?? comment?.name ?? "Unknown", text: shoutout?.message ?? comment?.body ?? "", postTitle: post?.title, postHref: post ? `/${postKind}/${post.slug}` : null };
    }),
  );

  return (
    <>
      <PageHeader title="Shoutouts and comments" description="What listeners send in waits here for approval, unless System Settings publishes it straight away. Anything with a blocked word is hidden." />
      <nav aria-label="Filter by type" className="mb-2 flex gap-1">
        {(Object.keys(KINDS) as Kind[]).map((key) => (
          <Tab key={key} href={link({ kind: key })} active={key === kind}>
            {KINDS[key]}
          </Tab>
        ))}
      </nav>
      <nav aria-label="Filter by status" className="mb-4 flex gap-1">
        {(Object.keys(STATUSES) as Status[]).map((key) => (
          <Tab key={key} href={link({ status: key })} active={key === status}>
            {STATUSES[key]}
          </Tab>
        ))}
      </nav>
      {rows.length === 0 ? (
        <Card className="p-5">
          <EmptyState icon={MessageCircleHeart} title="Nothing here">
            {status === "pending" ? "You are all caught up." : "Nothing has been moved here yet."}
          </EmptyState>
        </Card>
      ) : (
        <ul className="grid gap-3">
          {rows.map(({ record, name, text, postTitle, postHref }) => (
            <li key={record.id}>
              <Card className="p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <p className="min-w-0 truncate text-sm font-medium">{name}</p>
                  <time dateTime={record.createdAt.toISOString()} className="text-xs text-muted tabular-nums">
                    {formatDate(record.createdAt, station.timezone)}, {formatTime(record.createdAt, station.timezone)}
                  </time>
                </div>
                <p className="mt-1 text-sm wrap-anywhere whitespace-pre-line text-muted">{text}</p>
                {postHref && (
                  <p className="mt-1 text-xs text-muted">
                    On{" "}
                    <Link href={postHref} className="text-secondary hover:underline">
                      {postTitle}
                    </Link>
                  </p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {status !== "approved" && <ActionButton action={setRecordStatusAction.bind(null, kind, record.id, "approved")}>Approve</ActionButton>}
                  {status !== "hidden" && (
                    <ActionButton variant="ghost" action={setRecordStatusAction.bind(null, kind, record.id, "hidden")}>
                      Hide
                    </ActionButton>
                  )}
                  <ActionButton variant="ghost" confirm="Delete this?" action={deleteRecordAction.bind(null, kind, record.id)}>
                    Delete
                  </ActionButton>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Pager page={result.page} totalPages={result.totalPages} href={(next) => link({ page: next })} />
    </>
  );
}

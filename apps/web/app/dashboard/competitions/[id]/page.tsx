import { Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { drawWinnerAction } from "@/app/dashboard/community-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { CompetitionForm } from "@/components/dashboard/community-forms";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader, Pager } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { formatDate, formatTime } from "@/lib/format";
import { competitionData, entryData, type CompetitionData } from "@/lib/services/community";

export const metadata: Metadata = { title: "Competition" };

const BLANK: CompetitionData = { title: "", summary: "", description: "", prize: "", imageUrl: "", question: "", closesAt: null, rules: "", winners: [] };

export default async function CompetitionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "community.manage")) return <Forbidden />;
  const { id } = await params;
  if (id === "new") {
    return (
      <>
        <PageHeader title="New competition" description="It stays a draft until you open it." />
        <CompetitionForm id={null} initial={BLANK} />
      </>
    );
  }

  const db = await getDb();
  const record = await db.records.findById(id).catch(() => null);
  const data = record ? competitionData(record) : null;
  if (!record || !data || record.stationId !== station.id || record.kind !== "competition") notFound();
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1);
  const entries = await db.records.list({ stationId: station.id, kind: "competition_entry", parentId: record.id }, { page, perPage: 25 });

  return (
    <>
      <PageHeader title="Edit competition" description="Entries contain personal data, so delete the competition once it has been settled." />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <CompetitionForm id={record.id} initial={data} />
        <div className="grid content-start gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Winners</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              {data.winners.length > 0 ? (
                <ol className="grid gap-1 text-sm">
                  {data.winners.map((winner) => (
                    <li key={winner.entryId} className="font-medium">
                      {winner.name}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-muted">Nobody has been drawn yet.</p>
              )}
              <div>
                <ActionButton action={drawWinnerAction.bind(null, record.id)}>{data.winners.length > 0 ? "Draw another" : "Draw a winner"}</ActionButton>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Entries ({entries.total})</CardTitle>
            </CardHeader>
            <CardContent>
              {entries.items.length === 0 ? (
                <p className="text-sm text-muted">No entries yet.</p>
              ) : (
                <ul className="grid gap-3">
                  {entries.items.map((entry) => {
                    const details = entryData(entry);
                    return (
                      <li key={entry.id} className="text-sm">
                        <p className="truncate font-medium">{details?.name ?? "Unreadable entry"}</p>
                        <p className="truncate text-xs text-muted">
                          {details?.email} · {formatDate(entry.createdAt, station.timezone)}, {formatTime(entry.createdAt, station.timezone)}
                        </p>
                        {details?.answer && <p className="mt-0.5 text-muted">{details.answer}</p>}
                      </li>
                    );
                  })}
                </ul>
              )}
              <Pager page={entries.page} totalPages={entries.totalPages} href={(next) => `/dashboard/competitions/${record.id}?page=${next}`} />
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

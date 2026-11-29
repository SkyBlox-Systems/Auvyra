import { Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PollForm } from "@/components/dashboard/community-forms";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { pollData, pollResults, type PollData } from "@/lib/services/community";

export const metadata: Metadata = { title: "Poll" };

const BLANK: PollData = {
  question: "",
  options: [
    { id: "a", label: "" },
    { id: "b", label: "" },
  ],
  closesAt: null,
};

export default async function PollPage({ params }: { params: Promise<{ id: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "community.manage")) return <Forbidden />;
  const { id } = await params;
  if (id === "new") {
    return (
      <>
        <PageHeader title="New poll" description="It stays a draft until you open it." />
        <PollForm id={null} initial={BLANK} />
      </>
    );
  }

  const db = await getDb();
  const record = await db.records.findById(id).catch(() => null);
  const data = record ? pollData(record) : null;
  if (!record || !data || record.stationId !== station.id || record.kind !== "poll") notFound();
  const results = await pollResults(db, record, null);

  return (
    <>
      <PageHeader title="Edit poll" description="Changing an option keeps its votes, so reword rather than replace." />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <PollForm id={record.id} initial={data} />
        {results && (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Results</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-3">
                {results.options.map((option) => (
                  <li key={option.id}>
                    <div className="flex justify-between gap-2 text-sm">
                      <span className="min-w-0">{option.label}</span>
                      <span className="shrink-0 text-muted tabular-nums">
                        {option.votes} ({option.percent}%)
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-elevated">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${option.percent}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}

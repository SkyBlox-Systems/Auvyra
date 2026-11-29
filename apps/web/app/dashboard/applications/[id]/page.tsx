import { Badge, Card, CardContent } from "@auvyra/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReviewControls } from "@/components/dashboard/application-controls";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { formatDate, formatTime } from "@/lib/format";
import { positionLabels } from "@/lib/services/applications";

export const metadata: Metadata = { title: "Application" };

export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "applications.review")) return <Forbidden />;
  const db = await getDb();
  const application = await db.applications.findById((await params).id);
  if (application?.stationId !== station.id) notFound();

  const authorIds = [...new Set(application.notes.map((note) => note.authorId))];
  const authors = new Map((await Promise.all(authorIds.map((id) => db.users.findById(id)))).flatMap((author) => (author ? [[author.id, author.name]] : [])) as [string, string][]);

  return (
    <>
      <PageHeader title={application.applicantName} description={application.applicantEmail} action={<Badge>{positionLabels[application.position]}</Badge>} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-4">
          <Card>
            <CardContent className="grid gap-4">
              {Object.entries(application.answers).map(([question, answer]) => (
                <div key={question}>
                  <p className="text-sm font-medium">{question}</p>
                  <p className="mt-1 text-sm whitespace-pre-line text-muted">{answer}</p>
                </div>
              ))}
              {Object.keys(application.answers).length === 0 && <p className="text-sm text-muted">No answers were given.</p>}
            </CardContent>
          </Card>
          {application.notes.length > 0 && (
            <Card>
              <CardContent className="grid gap-3">
                <p className="text-sm font-medium">Internal notes</p>
                {application.notes.map((note) => (
                  <div key={note.createdAt.toISOString()}>
                    <p className="text-sm whitespace-pre-line">{note.body}</p>
                    <p className="text-xs text-muted">
                      {authors.get(note.authorId) ?? "Former staff"} · {formatDate(note.createdAt, station.timezone)}, {formatTime(note.createdAt, station.timezone)}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
        <Card>
          <CardContent>
            <ReviewControls id={application.id} status={application.status} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}

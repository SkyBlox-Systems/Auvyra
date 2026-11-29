import { Badge, Card } from "@auvyra/ui";
import { CalendarClock } from "lucide-react";
import type { Metadata } from "next";
import { deleteAnnouncementAction } from "@/app/dashboard/seasonal-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { AnnouncementForm } from "@/components/dashboard/announcement-form";
import { EmptyState, Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { announcementStatus, loadAnnouncements } from "@/lib/announcements";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { formatDate, formatTime } from "@/lib/format";

export const metadata: Metadata = { title: "Announcements" };

export default async function AnnouncementsPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "station.manage")) return <Forbidden />;
  const announcements = await loadAnnouncements(await getDb(), station.id);
  const when = (iso: string) => `${formatDate(new Date(iso), station.timezone)}, ${formatTime(new Date(iso), station.timezone)}`;

  return (
    <>
      <PageHeader title="Announcements" description={`Banners that appear and disappear at the times you set, in ${station.timezone} time. Use them for a Christmas schedule, a competition deadline or a studio closure.`} />
      <AnnouncementForm />

      <h2 className="mt-8 mb-3 text-sm font-medium">Your announcements</h2>
      {announcements.length === 0 ? (
        <Card className="max-w-2xl p-5">
          <EmptyState icon={CalendarClock} title="No announcements yet">
            Add one above. It shows only between the times you choose.
          </EmptyState>
        </Card>
      ) : (
        <ul className="grid max-w-2xl gap-2">
          {announcements.map((item) => {
            const status = announcementStatus(item);
            return (
              <li key={item.id}>
                <Card className="flex flex-wrap items-start gap-3 p-4">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="font-medium wrap-anywhere">{item.text}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {item.audience === "team" ? "The team" : "Visitors"}
                      {item.startsAt && ` · From ${when(item.startsAt)}`}
                      {item.endsAt && ` · Until ${when(item.endsAt)}`}
                      {!item.startsAt && !item.endsAt && " · Until you delete it"}
                    </p>
                  </div>
                  {status === "showing" ? <Badge variant="primary">Showing now</Badge> : <Badge>{status === "scheduled" ? "Scheduled" : "Finished"}</Badge>}
                  <ActionButton variant="ghost" confirm="Delete this announcement?" action={deleteAnnouncementAction.bind(null, item.id)}>
                    Delete
                  </ActionButton>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

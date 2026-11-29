import { Badge, Card } from "@auvyra/ui";
import { Pin } from "lucide-react";
import type { Metadata } from "next";
import { deleteNoticeAction } from "@/app/dashboard/notice-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { NoticeForm } from "@/components/dashboard/notice-form";
import { EmptyState, Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { NOTICE_ROLES } from "@/lib/notice-roles";
import { readNotice } from "@/lib/services/notices";

export const metadata: Metadata = { title: "Team Notices" };

export default async function NoticesPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "station.manage")) return <Forbidden />;
  const { items } = await (await getDb()).records.list({ stationId: station.id, kind: "notice" }, { perPage: 50 });
  const notices = items.flatMap((record) => readNotice(record) ?? []);
  const now = new Date();

  return (
    <>
      <PageHeader title="Team Notices" description="Post a message to the top of your team's dashboards. It also rings their bell." />
      <NoticeForm initial={{ id: null, title: "", body: "", roles: [], expiresAt: null }} />

      <h2 className="mt-8 mb-3 text-sm font-medium">Posted notices</h2>
      {notices.length === 0 ? (
        <Card className="p-5">
          <EmptyState icon={Pin} title="No notices yet">
            Rota changes, studio rules and reminders for the team belong here.
          </EmptyState>
        </Card>
      ) : (
        <ul className="grid max-w-2xl gap-2">
          {notices.map((notice) => {
            const expired = notice.expiresAt !== null && new Date(notice.expiresAt) <= now;
            return (
              <li key={notice.id}>
                <Card className="flex flex-wrap items-start gap-3 p-4">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="font-medium wrap-anywhere">{notice.title}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {notice.roles.length === 0 ? "Everyone" : notice.roles.map((role) => NOTICE_ROLES[role as keyof typeof NOTICE_ROLES] ?? role).join(", ")} · {formatDate(notice.createdAt, station.timezone)}
                      {notice.expiresAt && !expired && ` · Until ${formatDate(new Date(notice.expiresAt), station.timezone)}`}
                    </p>
                  </div>
                  {expired && <Badge>Expired</Badge>}
                  <ActionButton variant="ghost" confirm="Delete this notice?" action={deleteNoticeAction.bind(null, notice.id)}>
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

import { Card } from "@auvyra/ui";
import { Pin } from "lucide-react";
import { dismissNoticeAction } from "@/app/dashboard/notice-actions";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { formatRelative } from "@/lib/format";
import { noticesFor } from "@/lib/services/notices";
import { ActionButton } from "./action-button";

/** Notices from the station's managers, at the top of everyone's dashboard. */
export async function NoticesCard() {
  const { user, station } = await getDashboardContext();
  const notices = await noticesFor(await getDb(), station.id, user);
  if (notices.length === 0) return null;
  return (
    <section aria-label="Team notices" className="mb-6 grid gap-2">
      {notices.map((notice) => (
        <Card key={notice.id} className="flex items-start gap-3 border-primary/40 bg-primary/10 p-4">
          <Pin className="mt-0.5 size-4 shrink-0 text-secondary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-medium wrap-anywhere">{notice.title}</p>
            {notice.body && <p className="mt-1 text-sm wrap-anywhere whitespace-pre-line text-muted">{notice.body}</p>}
            <p className="mt-1 text-xs text-muted">
              {notice.author ? `${notice.author}, ` : ""}
              {formatRelative(notice.createdAt)}
            </p>
          </div>
          <ActionButton variant="ghost" action={dismissNoticeAction.bind(null, notice.id)}>
            Dismiss
          </ActionButton>
        </Card>
      ))}
    </section>
  );
}

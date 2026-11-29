import { Card, cn } from "@auvyra/ui";
import { contactStatusSchema } from "@auvyra/database";
import { Inbox } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ContactActions } from "@/components/dashboard/contact-row";
import { EmptyState, Forbidden } from "@/components/dashboard/states";
import { PageHeader, Pager } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { formatDate, formatTime } from "@/lib/format";

export const metadata: Metadata = { title: "Contact Submissions" };

const FILTERS = [
  { label: "Inbox", value: "new" },
  { label: "Read", value: "read" },
  { label: "Archived", value: "archived" },
] as const;

export default async function ContactSubmissionsPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "contact.review")) return <Forbidden />;

  const params = await searchParams;
  const status = contactStatusSchema.safeParse(params.status).data ?? "new";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const db = await getDb();
  const result = await db.contactSubmissions.list({ stationId: station.id, status }, { page, perPage: 20 });

  return (
    <>
      <PageHeader title="Contact Submissions" description="Messages from your public contact form. They contain personal data, so delete what you no longer need." />
      <nav aria-label="Filter by status" className="mb-4 flex gap-1">
        {FILTERS.map((filter) => (
          <Link
            key={filter.value}
            href={`/dashboard/contact?status=${filter.value}`}
            aria-current={status === filter.value ? "page" : undefined}
            className={cn("rounded-md px-3 py-1.5 text-sm transition-colors", status === filter.value ? "bg-primary/15 text-foreground" : "text-muted hover:text-foreground")}
          >
            {filter.label}
          </Link>
        ))}
      </nav>

      {result.items.length === 0 ? (
        <Card className="p-5">
          <EmptyState icon={Inbox} title={status === "new" ? "Your inbox is empty" : "Nothing here"}>
            Messages sent through your Contact page appear here.
          </EmptyState>
        </Card>
      ) : (
        <ul className="grid grid-cols-1 gap-3">
          {result.items.map((message) => (
            <li key={message.id}>
              <Card className="p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <p className="min-w-0 truncate text-sm font-medium">
                    {message.name}{" "}
                    <a href={`mailto:${message.email}`} className="font-normal text-secondary underline-offset-2 hover:underline">
                      {message.email}
                    </a>
                  </p>
                  <time dateTime={message.createdAt.toISOString()} className="text-xs text-muted tabular-nums">
                    {formatDate(message.createdAt, station.timezone)}, {formatTime(message.createdAt, station.timezone)}
                  </time>
                </div>
                {message.subject && <p className="mt-1 text-sm font-medium">{message.subject}</p>}
                <p className="mt-2 text-sm whitespace-pre-line text-muted">{message.message}</p>
                <div className="mt-3">
                  <ContactActions id={message.id} status={message.status} />
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Pager page={result.page} totalPages={result.totalPages} href={(next) => `/dashboard/contact?status=${status}&page=${next}`} />
    </>
  );
}

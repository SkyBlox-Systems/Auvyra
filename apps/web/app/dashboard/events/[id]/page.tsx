import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventForm } from "@/components/dashboard/community-forms";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { eventData, type EventData } from "@/lib/services/community";

export const metadata: Metadata = { title: "Event" };

const BLANK: EventData = { title: "", summary: "", description: "", imageUrl: "", location: "", startsAt: "", endsAt: null, ticketUrl: "", ticketLabel: "" };

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "community.manage")) return <Forbidden />;
  const { id } = await params;
  if (id === "new") {
    return (
      <>
        <PageHeader title="New event" description="It stays a draft until you publish it." />
        <EventForm id={null} initial={BLANK} />
      </>
    );
  }

  const record = await (await getDb()).records.findById(id).catch(() => null);
  const data = record ? eventData(record) : null;
  if (!record || !data || record.stationId !== station.id || record.kind !== "event") notFound();

  return (
    <>
      <PageHeader title="Edit event" />
      <EventForm id={record.id} initial={data} />
    </>
  );
}

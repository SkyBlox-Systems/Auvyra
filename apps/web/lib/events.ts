import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getPublicSite } from "./public-site";
import { eventData } from "./services/community";

/** A published event by its address, or a 404. */
export const loadEvent = cache(async (slug: string) => {
  const { db, station, config } = await getPublicSite();
  if (!config.features.events) notFound();
  const { items } = await db.records.list({ stationId: station.id, kind: "event", status: "published", value: slug.slice(0, 200) }, { perPage: 1 });
  const record = items[0];
  const data = record ? eventData(record) : null;
  if (!record || !data) notFound();
  return { record, data };
});

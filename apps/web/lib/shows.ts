import "server-only";
import { expandShows, slugSchema } from "@auvyra/database";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getPublicSite } from "./public-site";

const LOOK_AHEAD_MS = 30 * 24 * 60 * 60 * 1000;

/** A public show and its next airings, or a 404. Drafts and archived shows do not exist here. */
export const loadShow = cache(async (slug: string) => {
  if (!slugSchema.safeParse(slug).success) notFound();
  const { db, station } = await getPublicSite();
  const show = await db.shows.findBySlug(station.id, slug);
  if (!show || show.status !== "active") notFound();
  const now = new Date();
  const airings = expandShows([show], now, new Date(now.getTime() + LOOK_AHEAD_MS)).toSorted((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const presenters = await db.presenters.findByIds(show.presenterIds);
  return { show, airings, presenters };
});

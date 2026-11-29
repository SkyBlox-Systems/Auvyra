import { DateTime } from "luxon";
import type { Show } from "./schemas";

export interface ShowOccurrence {
  showId: string;
  name: string;
  /** The local calendar date this occurrence belongs to, in the show's time zone. */
  date: string;
  startsAt: Date;
  endsAt: Date;
  isSpecialEvent: boolean;
  rescheduled: boolean;
}

function toInstant(date: string, time: string, zone: string): DateTime {
  return DateTime.fromISO(`${date}T${time}`, { zone });
}

function localDates(show: Show, from: DateTime, to: DateTime): string[] {
  if (show.recurrence.frequency === "none") return [show.startDate];
  const dates: string[] = [];
  const first = DateTime.fromISO(show.startDate, { zone: show.timezone });
  const windowStart = from.setZone(show.timezone).startOf("day").minus({ days: 2 });
  const lastDay = to.setZone(show.timezone).startOf("day");
  let cursor = first > windowStart ? first : windowStart;
  while (cursor <= lastDay) {
    const date = cursor.toISODate()!;
    const expired = show.recurrence.until !== null && date > show.recurrence.until;
    if (expired) break;
    if (show.recurrence.daysOfWeek.includes(cursor.weekday)) dates.push(date);
    cursor = cursor.plus({ days: 1 });
  }
  return dates;
}

/**
 * Expands a show into the concrete occurrences overlapping `[from, to)`.
 * Wall-clock times are resolved in the show's own time zone per occurrence, so
 * a 20:00 show stays at 20:00 local time across daylight-saving changes.
 */
export function expandShow(show: Show, from: Date, to: Date): ShowOccurrence[] {
  const windowStart = DateTime.fromJSDate(from);
  const windowEnd = DateTime.fromJSDate(to);
  const occurrences: ShowOccurrence[] = [];

  for (const date of localDates(show, windowStart, windowEnd)) {
    const exception = show.exceptions.find((candidate) => candidate.date === date);
    if (exception?.type === "cancelled") continue;

    const startsAt = toInstant(date, exception?.startTime ?? show.startTime, show.timezone);
    const endsAt = startsAt.plus({ minutes: exception?.durationMinutes ?? show.durationMinutes });
    if (startsAt >= windowEnd || endsAt <= windowStart) continue;

    occurrences.push({
      showId: show.id,
      name: show.name,
      date,
      startsAt: startsAt.toJSDate(),
      endsAt: endsAt.toJSDate(),
      isSpecialEvent: show.isSpecialEvent,
      rescheduled: exception?.type === "rescheduled",
    });
  }
  return occurrences;
}

export function expandShows(shows: Show[], from: Date, to: Date): ShowOccurrence[] {
  return shows
    .flatMap((show) => expandShow(show, from, to))
    .toSorted((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

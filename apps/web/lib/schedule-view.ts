import type { ShowOccurrence } from "@auvyra/database";
import { DateTime } from "luxon";

const MINUTES_PER_DAY = 1440;

/** One piece of an occurrence on one calendar day. Overnight shows produce two. */
export interface DayBlock {
  key: string;
  showId: string;
  name: string;
  startMinute: number;
  endMinute: number;
  startsAt: Date;
  endsAt: Date;
  isSpecialEvent: boolean;
  rescheduled: boolean;
  continuesFromPreviousDay: boolean;
  lane: number;
  laneCount: number;
}

export interface WeekDay {
  date: string;
  label: string;
  isToday: boolean;
  blocks: DayBlock[];
}

/** The Monday of the week containing `date` (ISO), or of the current week in `zone`. */
export function weekStart(date: string | undefined, zone: string, now = new Date()): DateTime {
  const parsed = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? DateTime.fromISO(date, { zone }) : null;
  const anchor = parsed?.isValid ? parsed : DateTime.fromJSDate(now, { zone });
  return anchor.startOf("week");
}

function assignLanes(blocks: Omit<DayBlock, "lane" | "laneCount">[]): DayBlock[] {
  const sorted = blocks.toSorted((a, b) => a.startMinute - b.startMinute || a.endMinute - b.endMinute);
  const placed: DayBlock[] = [];
  let cluster: DayBlock[] = [];
  let clusterEnd = -1;

  const closeCluster = () => {
    const laneCount = Math.max(...cluster.map((block) => block.lane + 1), 1);
    for (const block of cluster) block.laneCount = laneCount;
    placed.push(...cluster);
    cluster = [];
  };

  for (const block of sorted) {
    if (block.startMinute >= clusterEnd) {
      closeCluster();
      clusterEnd = -1;
    }
    const taken = new Set(cluster.filter((other) => other.endMinute > block.startMinute).map((other) => other.lane));
    let lane = 0;
    while (taken.has(lane)) lane += 1;
    cluster.push({ ...block, lane, laneCount: 1 });
    clusterEnd = Math.max(clusterEnd, block.endMinute);
  }
  closeCluster();
  return placed;
}

/**
 * Lays occurrences onto the seven days from `monday`, in the station's zone.
 * Overlapping shows share a day's width side by side.
 */
/** `locale` names the days in the station's language on its public website. */
export function layoutWeek(occurrences: ShowOccurrence[], monday: DateTime, zone: string, now = new Date(), locale = "en"): WeekDay[] {
  const today = DateTime.fromJSDate(now, { zone }).toISODate();

  return Array.from({ length: 7 }, (_, index) => {
    const dayStart = monday.plus({ days: index }).startOf("day");
    const dayEnd = dayStart.plus({ days: 1 });
    const blocks = occurrences.flatMap((occurrence) => {
      const startsAt = DateTime.fromJSDate(occurrence.startsAt, { zone });
      const endsAt = DateTime.fromJSDate(occurrence.endsAt, { zone });
      if (startsAt >= dayEnd || endsAt <= dayStart) return [];
      const start = startsAt < dayStart ? dayStart : startsAt;
      const end = endsAt > dayEnd ? dayEnd : endsAt;
      // Wall-clock minutes, so a block sits at its real position on daylight-saving days.
      const startMinute = start.hour * 60 + start.minute;
      const endMinute = end.equals(dayEnd) ? MINUTES_PER_DAY : end.hour * 60 + end.minute;
      return [
        {
          key: `${occurrence.showId}-${occurrence.date}-${index}`,
          showId: occurrence.showId,
          name: occurrence.name,
          startMinute,
          endMinute: Math.max(endMinute, startMinute + 15),
          startsAt: occurrence.startsAt,
          endsAt: occurrence.endsAt,
          isSpecialEvent: occurrence.isSpecialEvent,
          rescheduled: occurrence.rescheduled,
          continuesFromPreviousDay: startsAt < dayStart,
        },
      ];
    });
    return {
      date: dayStart.toISODate()!,
      label: dayStart.setLocale(locale).toFormat("ccc d"),
      isToday: dayStart.toISODate() === today,
      blocks: assignLanes(blocks),
    };
  });
}

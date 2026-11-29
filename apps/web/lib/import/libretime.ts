import type { FetchJson } from "./wordpress";
import { decodeEntities, emptyBundle, plainText, webAddress, type ImportBundle, type ImportedShow } from "./types";

/**
 * LibreTime and Airtime. Their schedule is public through the same feed their website widgets use,
 * week-info: this week's and next week's shows, in the station's own time. Repeating shows are
 * worked out from those two weeks. Nothing else is public, so there are no hosts to bring.
 */

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");

/** "2026-11-24 08:00:00" read as written, with no time zone applied. */
const local = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(value.trim());
  return match ? { at: Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5])), time: `${match[4]}:${match[5]}` } : null;
};

export async function fromLibreTime(base: string, fetchJson: FetchJson): Promise<ImportBundle> {
  const bundle = emptyBundle(`LibreTime (${new URL(base).host})`);
  const week = await fetchJson(`${base}/api/week-info`);
  if (week.status !== 200 || !isObject(week.json)) {
    throw new Error("That address didn't share a LibreTime or Airtime schedule. Check it's the address of LibreTime itself, and that its public schedule isn't switched off.");
  }
  // The station's time zone, when this version shares it.
  const metadata = await fetchJson(`${base}/api/station-metadata`).catch(() => null);
  const timezone = metadata?.status === 200 && isObject(metadata.json) ? text(metadata.json.timezone) || null : null;
  if (!timezone) bundle.warnings.push("LibreTime didn't say its time zone, so the times are taken to be in your station's time zone. Check a show or two after importing.");

  const shows = new Map<string, ImportedShow>();
  // Each slot, and the weeks it was seen in: in both, it repeats weekly; in one, it's a one-off.
  const seen = new Map<string, { show: ImportedShow; day: number; start: string; minutes: number; weeks: Set<string>; date: string }>();
  for (const [key, entries] of Object.entries(week.json)) {
    if (!/^(next)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/.test(key) || !Array.isArray(entries)) continue;
    const weekOf = key.startsWith("next") ? "next" : "this";
    for (const entry of entries.filter(isObject)) {
      const name = decodeEntities(text(entry.name)).trim();
      const startText = text(entry.starts) || text(entry.start_timestamp);
      const starts = local(startText);
      const ends = local(text(entry.ends) || text(entry.end_timestamp));
      if (!name || !starts || !ends || ends.at <= starts.at) continue;
      const day = ((new Date(starts.at).getUTCDay() + 6) % 7) + 1;
      const minutes = Math.min(1440, Math.round((ends.at - starts.at) / 60_000));
      const show = shows.get(name.toLowerCase()) ?? {
        name,
        description: plainText(text(entry.description) || text(entry.instance_description)).slice(0, 2000),
        artworkUrl: webAddress(text(entry.image_path), base),
        presenters: [],
        slots: [],
        timezone,
      };
      shows.set(name.toLowerCase(), show);
      const slotKey = `${name.toLowerCase()}|${day}|${starts.time}|${minutes}`;
      const slot = seen.get(slotKey) ?? { show, day, start: starts.time, minutes, weeks: new Set<string>(), date: startText.trim().slice(0, 10) };
      slot.weeks.add(weekOf);
      seen.set(slotKey, slot);
    }
  }
  let oneOffs = 0;
  for (const slot of seen.values()) {
    const weekly = slot.weeks.size > 1;
    if (!weekly) oneOffs += 1;
    slot.show.slots.push({ day: slot.day, start: slot.start, minutes: slot.minutes, ...(weekly ? {} : { once: slot.date }) });
  }
  bundle.shows = [...shows.values()];
  if (bundle.shows.length === 0) bundle.warnings.push("There are no shows in LibreTime's schedule for this week or next.");
  else {
    bundle.warnings.push("LibreTime doesn't share who presents each show, so link presenters to the shows after importing.");
    if (oneOffs > 0) bundle.warnings.push(`${oneOffs} ${oneOffs === 1 ? "slot was" : "slots were"} only in one of the two weeks, so ${oneOffs === 1 ? "it's" : "they're"} imported as one-off shows on that date. Make any that repeat weekly after importing.`);
  }
  return bundle;
}

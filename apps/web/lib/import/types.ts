/**
 * What an importer reads from another dashboard, in one shape whatever the source. Each source
 * (WordPress, LibreTime, a spreadsheet) turns its own data into this, and apply.ts saves it.
 */

export type ImportKind = "presenters" | "shows" | "news" | "pages" | "subscribers";
export const IMPORT_KINDS: ImportKind[] = ["presenters", "shows", "news", "pages", "subscribers"];

export interface ImportedPresenter {
  name: string;
  /** Plain text. */
  bio: string;
  photoUrl: string | null;
  /** Names they broadcast under, for live-host.ts. */
  djNames: string[];
}

/** One weekly slot: ISO weekday (1 is Monday), a local start time and a length. */
export interface ShowSlot {
  day: number;
  start: string;
  minutes: number;
  /** For a one-off broadcast, its local date ("2026-11-24"). Absent for a weekly slot. */
  once?: string;
}

export interface ImportedShow {
  name: string;
  /** Plain text. */
  description: string;
  artworkUrl: string | null;
  /** Presenter names, matched to imported or existing presenters. */
  presenters: string[];
  slots: ShowSlot[];
  /** The time zone the slots are in. Null means the station's. */
  timezone: string | null;
}

export interface ImportedPost {
  title: string;
  /** HTML. It's cleaned before it's saved. */
  body: string;
  publishedAt: Date | null;
  imageUrl: string | null;
  category: string | null;
  slug: string | null;
}

export interface ImportedSubscriber {
  email: string;
  /** When they agreed to the emails, if the old system recorded it. */
  consentedAt: string | null;
}

export interface ImportBundle {
  /** Where it came from, for the activity log: "WordPress (radio.example.com)". */
  source: string;
  presenters: ImportedPresenter[];
  shows: ImportedShow[];
  news: ImportedPost[];
  pages: ImportedPost[];
  subscribers: ImportedSubscriber[];
  /** Things that were skipped or guessed, to show before anything is saved. */
  warnings: string[];
}

export const emptyBundle = (source: string): ImportBundle => ({ source, presenters: [], shows: [], news: [], pages: [], subscribers: [], warnings: [] });

/** Most of anything imported at once, so one import can't run for ever or fill the disk. */
export const IMPORT_LIMITS = { presenters: 200, shows: 300, news: 1000, pages: 200, subscribers: 20_000, images: 300 } as const;

const DAY_NAMES: Record<string, number> = {
  mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, weds: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5, sat: 6, saturday: 6, sun: 7, sunday: 7,
};

/** "Monday", "mon", "1" (Monday) or "0"/"7" (Sunday) as an ISO weekday. Null if it isn't one. */
export function parseDay(value: string | number): number | null {
  const text = String(value).trim().toLowerCase().replace(/\.$/, "");
  if (/^[0-7]$/.test(text)) return Number(text) === 0 ? 7 : Number(text);
  return DAY_NAMES[text] ?? null;
}

/**
 * Days written the ways people write them: "Mon, Wed, Fri", "Monday-Friday", "weekdays", "daily",
 * "weekends". Empty when nothing could be read.
 */
export function parseDays(value: string): number[] {
  const text = value.trim().toLowerCase();
  if (!text) return [];
  if (/^(daily|every ?day|all|7 days|mon(day)?\s*[-–to]+\s*sun(day)?)$/.test(text)) return [1, 2, 3, 4, 5, 6, 7];
  if (/^(weekdays?|mon(day)?\s*[-–to]+\s*fri(day)?)$/.test(text)) return [1, 2, 3, 4, 5];
  if (/^weekends?$/.test(text)) return [6, 7];
  const days = new Set<number>();
  for (const part of text.split(/[,;/&+]|\band\b/)) {
    const range = /^\s*([a-z0-9]+)\s*(?:-|–|to)\s*([a-z0-9]+)\s*$/.exec(part);
    if (range) {
      const from = parseDay(range[1]!);
      const to = parseDay(range[2]!);
      if (from === null || to === null) return [];
      for (let day = from; ; day = (day % 7) + 1) {
        days.add(day);
        if (day === to) break;
      }
      continue;
    }
    if (!part.trim()) continue;
    const day = parseDay(part);
    if (day === null) return [];
    days.add(day);
  }
  return [...days].sort((a, b) => a - b);
}

/** "8", "8am", "8:30 pm", "20:30", "20.30", "2030" or "20:30:00" as "HH:mm". Null if it isn't a time. */
export function parseTime(value: string): string | null {
  const text = value.trim().toLowerCase().replace(/\s+/g, "");
  const match = /^(\d{1,2})(?:[:.h]?(\d{2}))?(?::\d{2})?(am|pm|a|p)?$/.exec(text);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  const meridian = match[3];
  if (meridian) {
    if (hour < 1 || hour > 12) return null;
    if (meridian.startsWith("p") && hour !== 12) hour += 12;
    if (meridian.startsWith("a") && hour === 12) hour = 0;
  }
  if (hour === 24 && minute === 0) hour = 0;
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Minutes from a start to an end time, running past midnight when the end is earlier. */
export function minutesBetween(start: string, end: string): number {
  const length = (minutesOf(end) - minutesOf(start) + 24 * 60) % (24 * 60);
  return length === 0 ? 24 * 60 : length;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”" };

/** WordPress sends titles with HTML entities in them. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const point = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(point) && point > 0 && point < 0x110000 ? String.fromCodePoint(point) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/** The most text read from any one field of another site. Longer is cut off, not refused. */
export const MOST_TEXT = 1_000_000;

/**
 * Removes whole <script> and <style> blocks. Written as a single pass, not a pattern: the text comes
 * from someone else's site, and a pattern that looks ahead for each closing tag can be made to take
 * hours by a page of opening tags with none closed.
 */
function withoutBlocks(html: string, name: string): string {
  const lower = html.toLowerCase();
  const open = `<${name}`;
  const close = `</${name}>`;
  let out = "";
  let at = 0;
  for (;;) {
    const start = lower.indexOf(open, at);
    if (start < 0) return out + html.slice(at);
    const end = lower.indexOf(close, start);
    // Never closed: everything after it is the block.
    if (end < 0) return out + html.slice(at, start);
    out += `${html.slice(at, start)} `;
    at = end + close.length;
  }
}

/** Removes tags, turning the ones that end a line into line breaks. One pass, for the same reason. */
function withoutTags(html: string): string {
  let out = "";
  let at = 0;
  for (;;) {
    const start = html.indexOf("<", at);
    if (start < 0) return out + html.slice(at);
    const end = html.indexOf(">", start);
    if (end < 0) return out + html.slice(at);
    const tag = html.slice(start + 1, Math.min(end, start + 12)).toLowerCase();
    out += html.slice(at, start) + (/^(br\b|\/p\b|\/div\b|\/li\b|\/h\d\b)/.test(tag) ? "\n" : " ");
    at = end + 1;
  }
}

/** HTML to plain text, for biographies and descriptions. */
export function plainText(html: string): string {
  return decodeEntities(withoutTags(withoutBlocks(withoutBlocks(html.slice(0, MOST_TEXT), "script"), "style")))
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A full web address, or null. */
export function webAddress(value: string | null | undefined, base?: string): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim(), base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

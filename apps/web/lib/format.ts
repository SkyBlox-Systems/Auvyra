/** A date picker works in the browser's own time, so stored instants are converted both ways. */
export function toLocalInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function fromLocalInput(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

export function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatRelative(date: Date, now = new Date(), locale = "en"): string {
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
  const units = [
    ["day", 86_400],
    ["hour", 3600],
    ["minute", 60],
  ] as const;
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return relative.format(Math.trunc(seconds / size), unit);
  }
  return locale === "en" ? "just now" : relative.format(0, "second");
}

/** With `date`, the day of the month is added, so two weeks of the same show can be told apart. */
export function formatShowTime(startsAt: Date, endsAt: Date, timeZone: string, { date = false, locale = "en" } = {}): string {
  const day = new Intl.DateTimeFormat(locale, { weekday: "short", ...(date ? { month: "short", day: "numeric" } : {}), timeZone }).format(startsAt);
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone });
  return `${day}${date ? " ·" : ""} ${time.format(startsAt)}–${time.format(endsAt)}`;
}

/** An estimate from the words in rich text, at a typical reading pace. */
export function readingMinutes(html: string): number {
  const words = html.replace(/<[^>]+>/g, " ").trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

/** `locale` is the station's language on its public website. The dashboard stays in English. */
export function formatDate(date: Date, timeZone: string, locale = "en"): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(date);
}

export function formatTime(date: Date, timeZone: string, locale = "en"): string {
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(date);
}

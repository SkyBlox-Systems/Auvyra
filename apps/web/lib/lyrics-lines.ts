/**
 * Timed lyrics: each line with the moment in the song it is sung. Used on the server, to read what
 * LRCLIB sends, and in the browser, to follow the song. Imports nothing, so both can use it.
 */
export interface TimedLine {
  /** Seconds from the start of the song. */
  at: number;
  /** Empty for a gap in the singing. */
  text: string;
}

const STAMP = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

/**
 * Reads LRC, the usual way timed lyrics are written: "[01:02.34] A line". A line can carry several
 * stamps when it is sung more than once. Anything else, such as "[ar: Artist]", is skipped.
 */
export function parseLrc(text: string): TimedLine[] {
  const lines: TimedLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(STAMP)];
    if (stamps.length === 0) continue;
    const words = raw.replace(STAMP, "").trim();
    for (const [, minutes, seconds, fraction] of stamps) {
      const part = fraction ? Number(fraction) / 10 ** fraction.length : 0;
      lines.push({ at: Number(minutes) * 60 + Number(seconds) + part, text: words.slice(0, 300) });
    }
  }
  return lines.toSorted((a, b) => a.at - b.at).slice(0, 2000);
}

/** True when text is timed LRC rather than plain words. */
export const isLrc = (text: string) => /^\s*\[\d{1,3}:\d{2}/m.test(text);

/** Which line is being sung at this many seconds in: -1 before the first. */
export function lineAt(lines: TimedLine[], seconds: number): number {
  let found = -1;
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index]!.at <= seconds) found = index;
    else break;
  }
  return found;
}

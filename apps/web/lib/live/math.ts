/** The sums behind the desk, kept apart from the Web Audio code so they can be tested. */

/** Decibels for a sample peak between 0 and 1. Silence is -100, not minus infinity. */
export function toDecibels(peak: number): number {
  return peak > 0.00001 ? 20 * Math.log10(peak) : -100;
}

export function fromDecibels(decibels: number): number {
  return 10 ** (decibels / 20);
}

/** Where a level sits on a meter from 0 to 100, with -60 dB empty and 0 dB full. */
export function meterPosition(decibels: number, floor = -60): number {
  return Math.max(0, Math.min(100, ((decibels - floor) / -floor) * 100));
}

/**
 * A fader from 0 to 100 as a gain. 75 is "unity", where the sound is passed as it came, and the top
 * adds 10 dB. The curve is the shape of a real fader: most of the travel covers the useful range.
 */
export function faderGain(position: number): number {
  const value = Math.max(0, Math.min(100, position));
  if (value === 0) return 0;
  const decibels = value >= 75 ? ((value - 75) / 25) * 10 : value >= 25 ? ((value - 75) / 50) * 30 : -30 - ((25 - value) / 25) * 40;
  return fromDecibels(decibels);
}

export function faderDecibels(position: number): string {
  const gain = faderGain(position);
  if (gain === 0) return "off";
  const decibels = toDecibels(gain);
  return `${decibels > 0.05 ? "+" : ""}${decibels.toFixed(1)} dB`;
}

/**
 * The crossfader, from -1 (all deck A) to 1 (all deck B). Equal power, so the music is as loud in
 * the middle of a mix as at either end.
 */
export function crossfade(position: number): { a: number; b: number } {
  const angle = ((Math.max(-1, Math.min(1, position)) + 1) / 2) * (Math.PI / 2);
  return { a: Math.cos(angle), b: Math.sin(angle) };
}

/** How far to turn the music down while someone is talking: a gain, from the depth in decibels. */
export function duckingGain(talking: boolean, depthDecibels: number): number {
  return talking ? fromDecibels(-Math.abs(depthDecibels)) : 1;
}

/**
 * Whether a voice is present, with a hold: speech has gaps between words, and the music should not
 * leap back up in each one. Returns the new "talking until" time.
 */
export function holdVoice(decibels: number, now: number, heldUntil: number, threshold = -38, holdMs = 700): number {
  return decibels > threshold ? now + holdMs : heldUntil;
}

/**
 * What a meter shows next: it jumps up to a louder sound at once, and falls back at a steady rate,
 * so a short sound can be seen and the needle does not flicker.
 */
export function meterFall(shown: number, heard: number, elapsedMs: number, decibelsPerSecond = 26): number {
  return Math.max(heard, shown - (decibelsPerSecond * elapsedMs) / 1000, -100);
}

export function clock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

/** "Artist - Title" from a file name: the extension, track numbers and underscores go. */
export function titleFromFile(name: string): string {
  return name
    .replace(/\.[A-Za-z0-9]{2,5}$/, "")
    .replace(/_/g, " ")
    .replace(/^\s*\d{1,3}[\s.\-)]+(?=\S)/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

/** When the automix should start the next track: this many seconds before the playing one ends. */
export function shouldStartNext(currentTime: number, duration: number, fadeSeconds: number): boolean {
  return Number.isFinite(duration) && duration > fadeSeconds * 2 && duration - currentTime <= fadeSeconds;
}

import type { ListenerSample } from "@auvyra/database";
import { DateTime } from "luxon";

export const SAMPLE_INTERVAL_MS = 5 * 60 * 1000;

export interface ListenerSummary {
  peak: number;
  peakAt: Date | null;
  average: number;
  samples: number;
}

export function summarizeListeners(samples: ListenerSample[]): ListenerSummary {
  if (samples.length === 0) return { peak: 0, peakAt: null, average: 0, samples: 0 };
  let top = samples[0]!;
  let total = 0;
  for (const sample of samples) {
    total += sample.listeners;
    if (sample.listeners > top.listeners) top = sample;
  }
  return { peak: top.listeners, peakAt: top.createdAt, average: Math.round(total / samples.length), samples: samples.length };
}

export interface HeatmapCell {
  /** Monday is 0, so the grid reads the way a week does. */
  day: number;
  hour: number;
  average: number | null;
}

/** Every hour of a typical week, in the station's own time. Hours with no reading stay empty. */
export function listenerHeatmap(samples: ListenerSample[], timezone: string): HeatmapCell[] {
  const totals = new Array<number>(7 * 24).fill(0);
  const counts = new Array<number>(7 * 24).fill(0);
  for (const sample of samples) {
    const local = DateTime.fromJSDate(sample.createdAt, { zone: timezone });
    const index = (local.weekday - 1) * 24 + local.hour;
    totals[index]! += sample.listeners;
    counts[index]! += 1;
  }
  return totals.map((total, index) => ({ day: Math.floor(index / 24), hour: index % 24, average: counts[index] ? Math.round(total / counts[index]!) : null }));
}

export interface ChartPoint {
  at: string;
  listeners: number | null;
}

/** Keeps each bucket's peak, so a brief spike still shows on a long range. Gaps stay empty. */
export function bucketSamples(samples: ListenerSample[], from: Date, to: Date, buckets: number): ChartPoint[] {
  const start = from.getTime();
  const width = (to.getTime() - start) / buckets;
  const peaks = new Array<number | null>(buckets).fill(null);
  for (const sample of samples) {
    const index = Math.min(buckets - 1, Math.floor((sample.createdAt.getTime() - start) / width));
    if (index >= 0) peaks[index] = Math.max(peaks[index] ?? 0, sample.listeners);
  }
  return peaks.map((listeners, index) => ({ at: new Date(start + index * width).toISOString(), listeners }));
}

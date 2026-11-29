"use client";

import { useState } from "react";
import type { HeatmapCell } from "@/lib/analytics";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const LABELLED_HOURS = new Set([0, 6, 12, 18]);

/** One hue, more meaning stronger, so it stays readable in every theme a station might pick. */
const shade = (value: number, max: number) => `color-mix(in srgb, var(--primary) ${Math.round(12 + (value / max) * 88)}%, transparent)`;

/** When a station's audience actually listens: average listeners by weekday and hour. */
export function ListenerHeatmap({ cells }: { cells: HeatmapCell[] }) {
  const [active, setActive] = useState<HeatmapCell | null>(null);
  const max = Math.max(...cells.map((cell) => cell.average ?? 0), 1);
  const at = (day: number, hour: number) => cells[day * 24 + hour]!;

  return (
    <figure className="relative">
      <div className="overflow-x-auto">
        <div role="img" aria-label="Average listeners by day and hour" className="grid min-w-[36rem] grid-cols-[2.5rem_repeat(24,minmax(0,1fr))] gap-0.5" onPointerLeave={() => setActive(null)}>
          <span />
          {Array.from({ length: 24 }, (_, hour) => (
            <span key={hour} className="text-center text-[10px] text-muted tabular-nums">
              {LABELLED_HOURS.has(hour) ? String(hour).padStart(2, "0") : ""}
            </span>
          ))}
          {DAYS.map((label, day) => (
            <div key={label} className="contents">
              <span className="self-center text-xs text-muted">{label}</span>
              {Array.from({ length: 24 }, (_, hour) => {
                const cell = at(day, hour);
                return (
                  <span
                    key={hour}
                    data-testid="heat-cell"
                    className="aspect-square rounded-[3px] bg-elevated"
                    style={cell.average === null ? undefined : { background: shade(cell.average, max) }}
                    onPointerEnter={() => setActive(cell)}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <figcaption className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span className="min-h-4">{active ? `${DAYS[active.day]} ${String(active.hour).padStart(2, "0")}:00: ${active.average === null ? "No readings" : `${active.average} listeners on average`}` : "Point at a square for its average."}</span>
        <span className="flex items-center gap-1.5">
          Fewer
          <span aria-hidden="true" className="h-2 w-20 rounded-full" style={{ background: "linear-gradient(90deg, color-mix(in srgb, var(--primary) 12%, transparent), var(--primary))" }} />
          More
        </span>
      </figcaption>
    </figure>
  );
}

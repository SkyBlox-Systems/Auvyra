"use client";

import { useMemo, useRef, useState } from "react";
import type { ChartPoint } from "@/lib/analytics";

const WIDTH = 800;
const HEIGHT = 240;
const PLOT = { top: 12, right: 12, bottom: 24, left: 40 };

function niceMax(value: number): number {
  if (value <= 4) return 4;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].map((step) => step * magnitude).find((step) => step >= value) ?? value;
}

const pathFor = (points: { x: number; y: number | null }[]) => {
  let path = "";
  let drawing = false;
  for (const { x, y } of points) {
    if (y === null) {
      drawing = false;
      continue;
    }
    path += `${drawing ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)} `;
    drawing = true;
  }
  return path;
};

/** One series, so no legend: the card title names it. Gaps mean no reading was taken. */
export function ListenerChart({ points, timezone, longRange }: { points: ChartPoint[]; timezone: string; longRange: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  const [active, setActive] = useState<number | null>(null);

  const format = useMemo(
    () =>
      new Intl.DateTimeFormat("en", longRange ? { month: "short", day: "numeric", hour: "2-digit", hourCycle: "h23", timeZone: timezone } : { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: timezone }),
    [longRange, timezone],
  );

  const max = niceMax(Math.max(...points.map((point) => point.listeners ?? 0), 1));
  const innerWidth = WIDTH - PLOT.left - PLOT.right;
  const innerHeight = HEIGHT - PLOT.top - PLOT.bottom;
  const xAt = (index: number) => PLOT.left + (index / Math.max(1, points.length - 1)) * innerWidth;
  const yAt = (value: number) => PLOT.top + innerHeight - (value / max) * innerHeight;
  const plotted = points.map((point, index) => ({ x: xAt(index), y: point.listeners === null ? null : yAt(point.listeners) }));
  const ticks = [0, max / 2, max];
  const labelEvery = Math.max(1, Math.floor(points.length / 5));
  const focused = active === null ? null : points[active];

  function onMove(clientX: number) {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const ratio = ((clientX - box.left) / box.width) * WIDTH;
    setActive(Math.max(0, Math.min(points.length - 1, Math.round(((ratio - PLOT.left) / innerWidth) * (points.length - 1)))));
  }

  return (
    <figure className="relative">
      <svg
        ref={ref}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label="Peak listeners over time"
        className="w-full touch-none"
        onPointerMove={(event) => onMove(event.clientX)}
        onPointerLeave={() => setActive(null)}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={PLOT.left} x2={WIDTH - PLOT.right} y1={yAt(tick)} y2={yAt(tick)} stroke="var(--border)" />
            <text x={PLOT.left - 8} y={yAt(tick) + 4} textAnchor="end" fontSize="11" fill="var(--muted-foreground)">
              {tick}
            </text>
          </g>
        ))}
        {points.map((point, index) =>
          index % labelEvery === 0 ? (
            <text key={point.at} x={xAt(index)} y={HEIGHT - 6} textAnchor="middle" fontSize="11" fill="var(--muted-foreground)">
              {format.format(new Date(point.at))}
            </text>
          ) : null,
        )}
        <path d={pathFor(plotted)} fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {/* A reading with a gap on each side has no line to sit on. */}
        {plotted.map((point, index) =>
          point.y !== null && plotted[index - 1]?.y == null && plotted[index + 1]?.y == null ? <circle key={points[index]!.at} cx={point.x} cy={point.y} r="4" fill="var(--primary)" /> : null,
        )}
        {active !== null && (
          <line x1={xAt(active)} x2={xAt(active)} y1={PLOT.top} y2={HEIGHT - PLOT.bottom} stroke="var(--border-strong)" />
        )}
        {active !== null && plotted[active]?.y != null && (
          <circle cx={xAt(active)} cy={plotted[active]!.y!} r="4" fill="var(--primary)" stroke="var(--surface)" strokeWidth="2" />
        )}
      </svg>
      {focused && (
        <figcaption
          className="pointer-events-none absolute top-1 -translate-x-1/2 rounded-md border border-border-strong bg-elevated px-2 py-1 text-xs whitespace-nowrap"
          style={{ left: `${Math.min(88, Math.max(12, (xAt(active ?? 0) / WIDTH) * 100))}%` }}
        >
          <span className="text-muted">{format.format(new Date(focused.at))}</span>{" "}
          <span className="font-medium tabular-nums">{focused.listeners ?? "No reading"}</span>
        </figcaption>
      )}
    </figure>
  );
}

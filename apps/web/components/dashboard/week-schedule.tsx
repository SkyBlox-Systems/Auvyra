import { cn } from "@auvyra/ui";
import { Sparkles } from "lucide-react";
import Link from "next/link";
import { formatTime } from "@/lib/format";
import type { DayBlock, WeekDay } from "@/lib/schedule-view";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const HOUR_HEIGHT = 44;

function blockLabel(block: DayBlock, timezone: string) {
  return `${formatTime(block.startsAt, timezone)}–${formatTime(block.endsAt, timezone)}`;
}

function Block({ block, timezone, href }: { block: DayBlock; timezone: string; href: string | null }) {
  const width = 100 / block.laneCount;
  const style = {
    top: (block.startMinute / 60) * HOUR_HEIGHT,
    height: Math.max(((block.endMinute - block.startMinute) / 60) * HOUR_HEIGHT - 2, 18),
    left: `${block.lane * width}%`,
    width: `calc(${width}% - 2px)`,
  };
  const className = cn(
    "absolute overflow-hidden rounded-sm border-l-2 px-1.5 py-0.5 text-xs leading-tight",
    block.isSpecialEvent ? "border-warning bg-warning/15" : "border-primary bg-primary/20",
    href && "transition-colors hover:bg-primary/35",
  );
  const content = (
    <>
      <span className="block truncate font-medium">
        {block.isSpecialEvent && <Sparkles className="mr-0.5 inline size-3 text-warning" aria-hidden="true" />}
        {block.name}
      </span>
      <span className="block truncate text-muted tabular-nums">{blockLabel(block, timezone)}</span>
    </>
  );
  return href ? (
    <Link href={href} className={className} style={style}>
      {content}
    </Link>
  ) : (
    <div className={className} style={style}>
      {content}
    </div>
  );
}

/** A full grid on wide screens. Seven narrow columns are unreadable on a phone, so it becomes an agenda. */
export function WeekSchedule({ days, timezone, canManage, slugs = {}, emptyText = "Nothing scheduled." }: { days: WeekDay[]; timezone: string; canManage: boolean; slugs?: Record<string, string>; emptyText?: string }) {
  const href = (block: DayBlock) => {
    if (canManage) return `/dashboard/schedule/${block.showId}`;
    const slug = slugs[block.showId];
    return slug ? `/shows/${slug}` : null;
  };

  return (
    <>
      <div className="hidden overflow-hidden rounded-lg border border-border bg-surface lg:block">
        <div className="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-b border-border">
          <span />
          {days.map((day) => (
            <p key={day.date} className={cn("border-l border-border px-2 py-2 text-center text-xs font-medium", day.isToday ? "text-secondary" : "text-muted")}>
              {day.label}
            </p>
          ))}
        </div>
        <div className="max-h-[68vh] overflow-y-auto">
          <div className="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]">
            <div>
              {HOURS.map((hour) => (
                <p key={hour} className="pr-2 text-right font-mono text-[10px] text-muted" style={{ height: HOUR_HEIGHT }}>
                  {String(hour).padStart(2, "0")}:00
                </p>
              ))}
            </div>
            {days.map((day) => (
              <div
                key={day.date}
                data-day={day.date}
                className={cn("relative border-l border-border", day.isToday && "bg-primary/5")}
                style={{
                  height: HOUR_HEIGHT * 24,
                  backgroundImage: "repeating-linear-gradient(to bottom, var(--border) 0 1px, transparent 1px 44px)",
                }}
              >
                {day.blocks.map((block) => (
                  <Block key={block.key} block={block} timezone={timezone} href={href(block)} />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      <ol className="grid gap-4 lg:hidden">
        {days.map((day) => (
          <li key={day.date}>
            <h2 className={cn("font-sans text-sm font-medium", day.isToday && "text-secondary")}>{day.label}</h2>
            {day.blocks.length === 0 ? (
              <p className="mt-1 text-sm text-muted">{emptyText}</p>
            ) : (
              <ul className="mt-1.5 grid gap-1.5">
                {day.blocks
                  .filter((block) => !block.continuesFromPreviousDay)
                  .map((block) => {
                    const target = href(block);
                    const row = (
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate font-medium">{block.name}</span>
                        <span className="shrink-0 text-xs text-muted tabular-nums">{blockLabel(block, timezone)}</span>
                      </span>
                    );
                    return (
                      <li key={block.key} className="rounded-md border border-border bg-surface px-3 py-2 text-sm">
                        {target ? <Link href={target}>{row}</Link> : row}
                      </li>
                    );
                  })}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </>
  );
}

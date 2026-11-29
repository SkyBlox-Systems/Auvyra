import { cn } from "../lib/utils";

const DELAYS = [0, 0.32, 0.14, 0.46, 0.24];

/** A small live-audio indicator. Pass `active={false}` to rest it. */
export function SignalBars({ active = true, className }: { active?: boolean; className?: string }) {
  return (
    <span aria-hidden="true" className={cn("inline-flex h-3.5 items-end gap-0.5", className)}>
      {DELAYS.map((delay) => (
        <span
          key={delay}
          className={cn("h-full w-0.5 rounded-full bg-current", active ? "signal-bar" : "scale-y-[0.35]")}
          style={active ? { animationDelay: `${delay}s` } : undefined}
        />
      ))}
    </span>
  );
}

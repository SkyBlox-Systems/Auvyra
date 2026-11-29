import type { SVGProps } from "react";
import { cn } from "../lib/utils";

/**
 * The Auvyra mark: five equalizer bars peaking into an "A", with the gap in the
 * center bar as its crossbar. Its colors come from the page, so it suits any station.
 */
export function LogoMark({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-7", className)} {...props}>
      <g fill="currentColor">
        <rect x="1.75" y="19.5" width="4.5" height="9" rx="2.25" />
        <rect x="7.75" y="11.5" width="4.5" height="17" rx="2.25" />
        <rect x="19.75" y="11.5" width="4.5" height="17" rx="2.25" />
        <rect x="25.75" y="19.5" width="4.5" height="9" rx="2.25" />
      </g>
      <g fill="var(--secondary)">
        <rect x="13.75" y="3" width="4.5" height="15" rx="2.25" />
        <rect x="13.75" y="21" width="4.5" height="7.5" rx="2.25" />
      </g>
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-foreground", className)}>
      <LogoMark />
      <span className="font-display text-xl font-semibold tracking-tight">Auvyra</span>
    </span>
  );
}

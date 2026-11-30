"use client";

import { cn } from "@auvyra/ui";
import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useT } from "@/components/station/i18n";

/**
 * A list that shows its first few items on a phone, with a button for the rest. On wider screens
 * everything shows and the button isn't there, so it only saves space where space is short.
 */
export function FoldList({ items, keep = 3, label, className }: { items: { key: string | number; node: ReactNode }[]; keep?: number; label: string; className?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const hidden = items.length - keep;
  return (
    <div>
      <ol aria-label={label} className={className}>
        {items.map((item, index) => (
          <li key={item.key} className={cn(!open && index >= keep && "max-lg:hidden")}>
            {item.node}
          </li>
        ))}
      </ol>
      {hidden > 0 && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-border text-sm text-muted transition-colors hover:text-foreground lg:hidden"
        >
          {open ? t("Show fewer") : t("Show {count} more", { count: hidden })}
          <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

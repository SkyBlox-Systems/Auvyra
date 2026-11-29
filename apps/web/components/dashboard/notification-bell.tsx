"use client";

import { Button, cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@auvyra/ui";
import { Bell } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, useTransition } from "react";
import { markNotificationsReadAction } from "@/app/dashboard/email-actions";
import { formatRelative } from "@/lib/format";
import type { Notice } from "@/lib/services/notifications";

const POLL_MS = 30_000;

export function NotificationBell() {
  const [feed, setFeed] = useState<{ unread: number; items: Notice[] }>({ unread: 0, items: [] });
  const [, startTransition] = useTransition();

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/dashboard/notifications", { cache: "no-store" });
      if (response.ok && response.headers.get("content-type")?.includes("json")) setFeed((await response.json()) as typeof feed);
    } catch {
      // A failed check leaves the last list on screen, and the next one tries again.
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [refresh]);

  function markRead() {
    setFeed((current) => ({ unread: 0, items: current.items.map((item) => ({ ...item, unread: false })) }));
    startTransition(() => markNotificationsReadAction());
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={feed.unread > 0 ? `Notifications, ${feed.unread} unread` : "Notifications"}>
          <Bell aria-hidden="true" />
          {feed.unread > 0 && (
            <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground tabular-nums">
              {feed.unread > 9 ? "9+" : feed.unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-2rem)] p-1">
        <p className="px-2 py-1.5 text-sm font-medium">Notifications</p>
        {feed.items.length === 0 ? (
          <p className="px-2 pb-2 text-sm text-muted">Nothing new.</p>
        ) : (
          <div className="max-h-80 overflow-y-auto">
            {feed.items.map((item) => (
              <DropdownMenuItem key={item.id} asChild>
                <Link href={item.href} className="grid gap-0.5">
                  <span className={cn("text-sm", item.unread ? "font-medium" : "text-muted")}>{item.title}</span>
                  <span className="text-xs text-muted">{formatRelative(new Date(item.createdAt))}</span>
                </Link>
              </DropdownMenuItem>
            ))}
          </div>
        )}
        <div className="mt-1 border-t border-border pt-1">
          {feed.unread > 0 && (
            <DropdownMenuItem
              onSelect={(event) => {
                // Stays open, so you can see them all go quiet.
                event.preventDefault();
                markRead();
              }}
            >
              Mark all as read
            </DropdownMenuItem>
          )}
          <DropdownMenuItem asChild>
            <Link href="/dashboard/account">Email settings</Link>
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

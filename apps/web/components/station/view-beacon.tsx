"use client";

import { useEffect } from "react";

/** Counts a read from the reader's browser, so crawlers and link previews are left out. */
export function ViewBeacon({ kind, id }: { kind: "news" | "articles"; id: string }) {
  useEffect(() => {
    const body = JSON.stringify({ kind, id });
    if (navigator.sendBeacon?.("/api/views", new Blob([body], { type: "application/json" }))) return;
    void fetch("/api/views", { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true }).catch(() => undefined);
  }, [kind, id]);
  return null;
}

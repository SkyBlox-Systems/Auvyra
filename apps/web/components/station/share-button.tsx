"use client";

import { Button } from "@auvyra/ui";
import { Check, Share2 } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { useT } from "./i18n";

const neverChanges = () => () => undefined;

/** Browsers only offer the clipboard on secure pages, so a copy button may have nothing to do. */
export function useCanCopy(): boolean {
  return useSyncExternalStore(
    neverChanges,
    () => "clipboard" in navigator,
    () => false,
  );
}

export function ShareButton({ title }: { title: string }) {
  const canCopy = useCanCopy();
  const [copied, setCopied] = useState(false);
  const t = useT();
  if (!canCopy) return null;

  async function share() {
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title, url: window.location.href });
        return;
      }
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Closing the share sheet counts as a rejection, and needs no message.
    }
  }

  return (
    <Button type="button" variant="ghost" size="sm" className="h-10 px-3" onClick={() => void share()}>
      {copied ? <Check aria-hidden="true" /> : <Share2 aria-hidden="true" />}
      {copied ? t("Link copied") : t("Share")}
    </Button>
  );
}

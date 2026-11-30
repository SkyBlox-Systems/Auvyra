"use client";

import { Button, Dialog, DialogContent, DialogDescription, DialogTitle } from "@auvyra/ui";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { SiteConfig } from "@/lib/site-config";
import { useT } from "@/components/station/i18n";

const COOKIE_KEY = "auvyra.cookies-accepted";
const POPUP_KEY = "auvyra.popup-seen";

function remember(storage: () => Storage, key: string) {
  try {
    storage().setItem(key, "1");
  } catch {
    // Private windows can refuse storage. The notice just comes back next visit.
  }
}

function seen(storage: () => Storage, key: string): boolean {
  try {
    return storage().getItem(key) === "1";
  } catch {
    return false;
  }
}

export function CookieNotice({ notice }: { notice: SiteConfig["cookieNotice"] }) {
  const t = useT();
  const [show, setShow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShow(!seen(() => localStorage, COOKIE_KEY)), 0);
    return () => clearTimeout(timer);
  }, []);

  if (!show) return null;
  return (
    <div role="region" aria-label={t("Cookie notice")} className="fixed inset-x-0 bottom-[4.5rem] z-50 border-t border-border-strong bg-surface p-3">
      <div className="site-width mx-auto flex flex-wrap items-center justify-between gap-3 text-sm">
        <p className="min-w-0 flex-1 basis-64">
          {notice.text}{" "}
          {notice.href && (
            <Link href={notice.href} className="underline underline-offset-2">
              {t("Learn more")}
            </Link>
          )}
        </p>
        <Button
          type="button"
          size="sm"
          onClick={() => {
            remember(() => localStorage, COOKIE_KEY);
            setShow(false);
          }}
        >
          {t("Got it")}
        </Button>
      </div>
    </div>
  );
}

/** Once per browser session, so it welcomes people without following them around. */
export function SitePopup({ popup }: { popup: SiteConfig["popup"] }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (seen(() => sessionStorage, POPUP_KEY)) return;
    const timer = setTimeout(() => {
      setOpen(true);
      remember(() => sessionStorage, POPUP_KEY);
    }, popup.delaySeconds * 1000);
    return () => clearTimeout(timer);
  }, [popup.delaySeconds]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogTitle>{popup.heading}</DialogTitle>
        <DialogDescription className="whitespace-pre-line">{popup.body}</DialogDescription>
        {popup.label && popup.href && (
          <Button asChild className="mt-2 w-fit">
            <Link href={popup.href} onClick={() => setOpen(false)}>
              {popup.label}
            </Link>
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Adds the scroll-in animation only once it can run, so nothing stays hidden
 * without JavaScript. It keeps watching, because a new page or a refreshed
 * builder canvas brings sections that would otherwise never be revealed.
 */
export function SiteMotion() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>("[data-site]");
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("in-view");
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    const watch = () => root.querySelectorAll("[data-animate]:not(.in-view)").forEach((target) => observer.observe(target));
    const changes = new MutationObserver(watch);
    watch();
    changes.observe(root, { childList: true, subtree: true });
    root.dataset.motionReady = "";
    return () => {
      observer.disconnect();
      changes.disconnect();
      delete root.dataset.motionReady;
    };
  }, []);

  return null;
}

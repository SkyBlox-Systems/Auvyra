"use client";

import { Button } from "@auvyra/ui";
import { useT } from "@/components/station/i18n";

export default function StationError({ reset }: { reset: () => void }) {
  const t = useT();
  return (
    <div className="mx-auto max-w-2xl px-4 py-20 sm:px-0">
      <h1 className="text-4xl font-semibold tracking-tight">{t("This page is having trouble.")}</h1>
      <p className="mt-3 text-muted">{t("Please try again in a moment.")}</p>
      <Button variant="secondary" className="mt-6" onClick={reset}>
        {t("Try again")}
      </Button>
    </div>
  );
}

"use client";

import { Button } from "@auvyra/ui";
import { CircleCheck } from "lucide-react";
import { useState, useTransition } from "react";
import { confirmSubscriptionAction, unsubscribeAction } from "@/app/(station)/newsletter/actions";
import type { FormResult } from "@/lib/forms";
import { useT } from "@/components/station/i18n";

/** A button rather than acting on the link alone, because mail scanners follow every link. */
export function NewsletterLinkButton({ action, id, token, label }: { action: "confirm" | "unsubscribe"; id: string; token: string; label: string }) {
  const t = useT();
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();

  if (result?.ok) {
    return (
      <p role="status" className="flex items-center gap-2 text-success">
        <CircleCheck className="size-5 shrink-0" aria-hidden="true" /> {result.message}
      </p>
    );
  }
  return (
    <div className="grid gap-3">
      {result?.message && (
        <p role="alert" className="text-sm text-danger">
          {result.message}
        </p>
      )}
      <Button
        type="button"
        className="w-fit"
        disabled={pending}
        onClick={() => startTransition(async () => setResult(await (action === "confirm" ? confirmSubscriptionAction : unsubscribeAction)(id, token)))}
      >
        {pending ? t("One moment…") : label}
      </Button>
    </div>
  );
}

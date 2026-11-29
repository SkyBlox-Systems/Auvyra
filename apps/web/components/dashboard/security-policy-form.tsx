"use client";

import { Button } from "@auvyra/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveSecurityPolicyAction } from "@/app/dashboard/security-actions";
import type { FormResult } from "@/lib/forms";

export function SecurityPolicyForm({ requireTwoFactor }: { requireTwoFactor: boolean }) {
  const router = useRouter();
  const [required, setRequired] = useState(requireTwoFactor);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const outcome = await saveSecurityPolicyAction({ requireTwoFactor: required });
          setResult(outcome);
          if (outcome.ok) router.refresh();
        });
      }}
    >
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={required} onChange={(event) => setRequired(event.target.checked)} />
        Require two-factor sign-in for everyone on the team
      </label>
      <p className="text-xs text-muted">Anyone without it is asked to set it up the next time they open the dashboard, before they can do anything else.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save security settings"}
        </Button>
        {result?.message && (
          <p role={result.ok ? "status" : "alert"} className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
            {result.message}
          </p>
        )}
      </div>
    </form>
  );
}

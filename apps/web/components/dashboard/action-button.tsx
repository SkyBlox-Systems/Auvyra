"use client";

import { Button, type ButtonProps } from "@auvyra/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import type { FormResult } from "@/lib/forms";

/** A button that runs a server action, refreshes the screen and reports the outcome. */
export function ActionButton({
  action,
  children,
  variant = "secondary",
  size = "sm",
  confirm,
}: {
  action: () => Promise<FormResult>;
  children: ReactNode;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  /** Asks for a second click first, for anything that interrupts the broadcast. */
  confirm?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [armed, setArmed] = useState(false);
  const [outcome, setOutcome] = useState<FormResult | null>(null);

  function run() {
    if (confirm && !armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    startTransition(async () => {
      const result = await action();
      setOutcome(result);
      if (result.ok) router.refresh();
    });
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button type="button" variant={armed ? "destructive" : variant} size={size} disabled={pending} onClick={run}>
        {armed ? confirm : children}
      </Button>
      {outcome?.message && (
        <span role="status" className={outcome.ok ? "text-xs text-success" : "text-xs text-danger"}>
          {outcome.message}
        </span>
      )}
    </span>
  );
}

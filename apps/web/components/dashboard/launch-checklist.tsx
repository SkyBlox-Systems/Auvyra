import { Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import { Circle, CircleCheck } from "lucide-react";
import Link from "next/link";
import { dismissChecklistAction } from "@/app/dashboard/backup-actions";
import type { LaunchStep } from "@/lib/services/launch-checklist";
import { ActionButton } from "./action-button";

/** "Getting ready": what is left before the station opens, ticked off as each thing is really done. */
export function LaunchChecklist({ steps }: { steps: LaunchStep[] }) {
  const done = steps.filter((step) => step.done).length;
  const finished = done === steps.length;
  return (
    <Card className="mt-6">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <CardTitle>{finished ? "Ready to launch" : "Getting ready"}</CardTitle>
        <ActionButton variant="ghost" action={dismissChecklistAction}>
          {finished ? "Hide this" : "Hide for good"}
        </ActionButton>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div>
          <p className="text-sm text-muted">{finished ? "Everything on the list is done." : `${done} of ${steps.length} done.`}</p>
          <div role="progressbar" aria-label="Launch checklist" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} className="mt-2 h-1.5 rounded-full bg-elevated">
            <div className="h-full rounded-full bg-primary" style={{ width: `${(done / steps.length) * 100}%` }} />
          </div>
        </div>
        <ul aria-label="Launch checklist steps" className="grid gap-x-6 gap-y-3 md:grid-cols-2">
          {steps.map((step) => (
            <li key={step.key} className="flex items-start gap-2.5 text-sm">
              {step.done ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden="true" />}
              <span className="min-w-0">
                {step.done ? (
                  <span className="text-muted line-through">{step.label}</span>
                ) : (
                  <Link href={step.href} className="font-medium underline-offset-2 hover:underline">
                    {step.label}
                  </Link>
                )}
                <span className="sr-only">{step.done ? " (done)" : " (to do)"}</span>
                {!step.done && <span className="block text-xs text-muted">{step.why}</span>}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

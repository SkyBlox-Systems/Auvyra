import type { LucideIcon } from "lucide-react";
import { CircleAlert, Lock } from "lucide-react";
import type { ReactNode } from "react";

export function EmptyState({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-2">
      <Icon className="mt-0.5 size-4 shrink-0 text-secondary" aria-hidden="true" />
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-0.5 text-sm text-muted">{children}</p>
      </div>
    </div>
  );
}

export function SectionError({ message }: { message: string }) {
  return (
    <p role="alert" className="flex items-center gap-2 py-2 text-sm text-danger">
      <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
      {message}
    </p>
  );
}

export function Forbidden() {
  return (
    <div className="max-w-md py-10">
      <Lock className="size-6 text-secondary" aria-hidden="true" />
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">You do not have access to this page.</h1>
      <p className="mt-2 text-sm text-muted">Ask your station owner if you need this permission.</p>
    </div>
  );
}

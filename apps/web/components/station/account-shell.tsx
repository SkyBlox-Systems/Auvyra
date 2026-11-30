import { Card } from "@auvyra/ui";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { AudioBars } from "./audio-bars";
import { getT } from "@/lib/i18n/server";

export interface AccountBenefit {
  icon: LucideIcon;
  title: string;
  text: string;
}

/** The frame for signing in and signing up: why it is worth it on one side, the form on the other. */
export async function AccountShell({
  stationName,
  title,
  description,
  benefits = [],
  footer,
  children,
}: {
  stationName: string;
  title: string;
  description: string;
  benefits?: AccountBenefit[];
  footer?: ReactNode;
  children: ReactNode;
}) {
  const t = await getT();
  return (
    <section className="relative overflow-hidden">
      <div
        className="absolute inset-0"
        style={{ backgroundImage: "radial-gradient(60% 90% at 15% 0%, color-mix(in srgb, var(--primary) 18%, transparent), transparent)" }}
      />
      <AudioBars className="absolute inset-x-0 bottom-0 h-1/2 opacity-15 mask-t-from-0% mask-t-to-75%" />
      <div className="animate-rise-in relative mx-auto grid site-width items-center gap-8 px-4 py-10 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,27rem)] lg:gap-16 lg:py-16">
        <div className="min-w-0">
          <p className="mb-2 text-xs font-medium tracking-[0.12em] text-secondary uppercase">{stationName}</p>
          <h1 className="font-display text-4xl font-semibold tracking-tight wrap-anywhere sm:text-5xl">{t(title)}</h1>
          <p className="mt-3 max-w-lg text-lg text-muted">{t(description)}</p>
          {benefits.length > 0 && (
            // Left out on phones, so the form is not pushed below the fold.
            <ul className="mt-8 hidden gap-5 lg:grid">
              {benefits.map(({ icon: Icon, title: heading, text }) => (
                <li key={heading} className="flex gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-md bg-primary/15 text-secondary">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span>
                    <span className="block font-medium">{t(heading)}</span>
                    <span className="block text-sm text-muted">{t(text)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="min-w-0">
          <Card className="site-card p-5 sm:p-7">{children}</Card>
          {footer && <p className="mt-4 text-center text-sm text-muted">{footer}</p>}
        </div>
      </div>
    </section>
  );
}

import { Card, CardContent, CardHeader, CardTitle, Logo } from "@auvyra/ui";
import type { Metadata } from "next";
import { DebugSignIn, LeaveDebugButton } from "@/components/support/debug-sign-in";
import { getDb } from "@/lib/db";
import { debugDetails } from "@/lib/services/support";
import { debugAccess, inDebugVisit } from "@/lib/services/support-access";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Support debug", robots: { index: false, follow: false } };

const when = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;

/**
 * A read-only page for the Auvyra team, opened with the code from a support report. The station's
 * admin chose to allow it and can end it from Get help. Nothing here changes anything.
 */
export default async function SupportDebugPage() {
  const db = await getDb();
  const signedIn = await inDebugVisit(db);
  const [details, access] = signedIn ? await Promise.all([debugDetails(db), debugAccess(db)]) : [null, null];

  return (
    <main className="mx-auto grid max-w-4xl gap-6 px-4 py-10">
      <Logo />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Support debug</h1>
        <p className="mt-1 text-sm text-muted">
          For the Auvyra team, with the access code from a support report. The station&apos;s admin allowed it, and every visit shows in their
          activity history.
        </p>
      </div>

      {!signedIn || !details ? (
        <DebugSignIn />
      ) : (
        <>
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <p>
                <span className="font-medium">{details.station.name}</span> · {details.station.url} · Auvyra {details.station.auvyraVersion}
                {access && (
                  <span className="block text-muted">
                    Access {access.reference ? `for ${access.reference} ` : ""}ends {when(access.expiresAt.toISOString())}.
                  </span>
                )}
              </p>
              <LeaveDebugButton />
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            {details.sections.map((section) => (
              <Card key={section.title}>
                <CardHeader>
                  <CardTitle>{section.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <dl className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
                    {section.items.map((item) => (
                      <div key={item.label} className="contents">
                        <dt className="text-muted">{item.label}</dt>
                        <dd className="wrap-anywhere">{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Recent errors</CardTitle>
            </CardHeader>
            <CardContent>
              {details.errors.length === 0 ? (
                <p className="text-sm text-muted">No server errors since Auvyra last started.</p>
              ) : (
                <ol aria-label="Recent errors" className="grid gap-2">
                  {details.errors.map((error, index) => (
                    <li key={index} className="rounded-md border border-border p-3 text-sm">
                      <p className="text-xs text-muted">
                        {error.at} · {error.where}
                      </p>
                      <p className="mt-1 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{error.message}</p>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Activity history</CardTitle>
            </CardHeader>
            <CardContent>
              <ol aria-label="Activity history" className="divide-y divide-border">
                {details.activity.map((entry, index) => (
                  <li key={index} className="flex items-baseline justify-between gap-4 py-2 text-sm">
                    <span className="min-w-0 wrap-anywhere">{entry.summary}</span>
                    <time dateTime={entry.at} className="shrink-0 text-xs text-muted">
                      {when(entry.at)}
                    </time>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </>
      )}
    </main>
  );
}

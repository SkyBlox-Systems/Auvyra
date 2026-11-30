import { Badge, Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import type { Metadata } from "next";
import { ChangelogText } from "@/components/dashboard/changelog-text";
import { EmptyState } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { Sparkles } from "lucide-react";
import { getDashboardContext } from "@/lib/auth/guards";
import { loadChangelog } from "@/lib/changelog";
import { getDb } from "@/lib/db";
import { compareVersions, currentVersion } from "@/lib/services/updates";
import { markWhatsNewSeen } from "@/lib/services/whats-new";

export const metadata: Metadata = { title: "What's New" };

/** The patch notes for this version and the ones before it, newest first. Everyone on the team can read them. */
export default async function WhatsNewPage() {
  const { user } = await getDashboardContext();
  // Reading them counts as seeing them, so the notice at the top goes.
  await markWhatsNewSeen(await getDb(), user);
  // Notes for versions newer than this one belong to an update not installed yet: Updates shows those.
  const versions = loadChangelog().filter((entry) => compareVersions(entry.version, currentVersion) <= 0);

  return (
    <>
      <PageHeader title="What's New" description={`What changed in each version of Auvyra. This station runs ${currentVersion}.`} />
      {versions.length === 0 ? (
        <Card className="max-w-3xl p-5">
          <EmptyState icon={Sparkles} title="No patch notes here">
            This copy of Auvyra came without its changelog. The notes for every version are on auvyra.org.
          </EmptyState>
        </Card>
      ) : (
        <div className="grid max-w-3xl gap-4">
          {versions.map((entry) => (
            <Card key={entry.version} id={`v${entry.version}`}>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-2">
                  Auvyra {entry.version}
                  {entry.version === currentVersion && <Badge variant="primary">Installed</Badge>}
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 text-sm">
                {entry.intro.map((line) => (
                  <p key={line} className="text-muted">
                    <ChangelogText text={line} />
                  </p>
                ))}
                {entry.sections.map((section, index) => (
                  <section key={`${section.title}-${index}`} className="grid gap-2">
                    {section.title && <h3 className="font-medium">{section.title}</h3>}
                    <ul className="grid list-disc gap-1.5 pl-5 text-muted">
                      {section.items.map((item, itemIndex) => (
                        <li key={itemIndex}>
                          <ChangelogText text={item} />
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

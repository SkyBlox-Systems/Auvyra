import { Button, Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import { Download } from "lucide-react";
import type { Metadata } from "next";
import { LiveOtherSoftware } from "@/components/dashboard/live-other-software";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { loadLiveConfig } from "@/lib/services/live";

export const metadata: Metadata = { title: "Go Live" };

/** auvyra.org, where the app is downloaded from. */
const productUrl = process.env.NEXT_PUBLIC_AUVYRA_URL || "https://auvyra.org";

/** Where the dashboard points presenters at the desk and the app. The desk itself is at /desk. */
export default async function LivePage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "onair.view")) return <Forbidden />;
  const config = await loadLiveConfig(await getDb(), station.id);

  return (
    <>
      <PageHeader title="Go Live" description={config.otherSoftware ? "Broadcast from your own computer, with the Auvyra Live app for Windows and Mac, or the program you already use." : "Broadcast from your own computer with the Auvyra Live app for Windows and Mac."} />
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>{config.enabled ? "The broadcast desk" : "Going live from the app is switched off"}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          {config.enabled ? (
            <>
              <p>
                Install Auvyra Live, enter this website&apos;s address, and sign in as you do here. The app opens the broadcast desk: a mixer for two microphones and this computer&apos;s sound, two music decks with a crossfader and automix, a wall of
                jingle pads, and your requests and shoutouts beside it.
              </p>
              <p className="text-muted">You never need a server address, port or DJ password. The app gets its own connection for you, and an owner can take it away under Integrations.</p>
              <div className="flex flex-wrap gap-2">
                <Button asChild>
                  <a href={`${productUrl}/api/live/download`}>
                    <Download className="size-4" aria-hidden="true" /> Download Auvyra Live for Windows
                  </a>
                </Button>
                {/* A plain link, so the desk loads afresh: its page alone is allowed a microphone. */}
                <Button asChild variant="secondary">
                  {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                  <a href="/desk">Look at the desk in this browser</a>
                </Button>
              </div>
              <p className="text-xs text-muted">
                For Windows 10 and 11. Windows may warn about an unknown publisher the first time: choose More info, then Run anyway. On a Mac, get the Mac version from the Auvyra Live page.{" "}
                <a href={`${productUrl}/live`} className="underline underline-offset-2">
                  More about Auvyra Live
                </a>
              </p>
              <p className="text-xs text-muted">In a browser you can set the desk up and rehearse, but only the app can go on air.</p>
            </>
          ) : (
            <p>{can(user.role, "integrations.manage") ? "Switch it on under Integrations, in the Auvyra Live section." : "Ask an owner or administrator to switch it on under Integrations."}</p>
          )}
        </CardContent>
      </Card>
      {config.enabled && config.otherSoftware && <LiveOtherSoftware />}
    </>
  );
}

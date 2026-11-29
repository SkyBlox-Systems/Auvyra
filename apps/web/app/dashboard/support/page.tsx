import { Card, CardContent } from "@auvyra/ui";
import type { Metadata } from "next";
import { endDebugAccessAction } from "@/app/dashboard/support-actions";
import { ActionButton } from "@/components/dashboard/action-button";
import { Forbidden } from "@/components/dashboard/states";
import { SupportConversations } from "@/components/dashboard/support-conversations";
import { SupportForm } from "@/components/dashboard/support-form";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { buildChannel } from "@/lib/build-channel";
import { openSupportConversations } from "@/lib/services/support";
import { debugAccess } from "@/lib/services/support-access";

export const metadata: Metadata = { title: "Get help" };

export default async function SupportPage() {
  const { user } = await getDashboardContext();
  if (!can(user.role, "system.manage")) return <Forbidden />;
  const db = await getDb();
  const [access, conversations] = await Promise.all([debugAccess(db), openSupportConversations(db)]);
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Get help"
        description={
          <>
            Tell the Auvyra team what&apos;s wrong, and send a report about how this station is set up. You&apos;ll see everything in it before
            it&apos;s sent. The answer may already be in{" "}
            <a href="https://support.skybloxsystems.co.uk" target="_blank" rel="noopener noreferrer" className="text-secondary underline underline-offset-2">
              our help articles
            </a>
            . Problems with updates or auvyra.org? Check{" "}
            <a href="https://status.skybloxsystems.co.uk/auvyra" target="_blank" rel="noopener noreferrer" className="text-secondary underline underline-offset-2">
              the Auvyra status page
            </a>{" "}
            first.
          </>
        }
      />
      {access && (
        <Card className="mb-4">
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="text-sm">
              The Auvyra team can open this station&apos;s debug page{access.reference ? ` for ${access.reference}` : ""} until{" "}
              {access.expiresAt.toISOString().slice(0, 16).replace("T", " ")} UTC.
            </p>
            <ActionButton action={endDebugAccessAction} confirm="End their access now?">
              End access now
            </ActionButton>
          </CardContent>
        </Card>
      )}
      <SupportConversations conversations={conversations} />
      {/* A testing build still asks for the tester's details, which auvyra.org needs until Auvyra is out. */}
      <SupportForm defaultName={user.name} defaultEmail={user.email} askTester={buildChannel() !== "public"} />
    </div>
  );
}

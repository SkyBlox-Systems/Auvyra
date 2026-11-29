import { Card } from "@auvyra/ui";
import { KeyRound, Plug, ShieldAlert } from "lucide-react";
import Link from "next/link";
import type { RadioView } from "@/lib/services/radio";
import { EmptyState, SectionError } from "./states";

const integrations = (
  <Link href="/dashboard/integrations" className="text-secondary underline underline-offset-2">
    Integrations
  </Link>
);

/** Shared states for every screen that needs a working AzuraCast API key. */
export function RadioNotice({ view }: { view: Exclude<RadioView<unknown>, { state: "ok" }> }) {
  return (
    <Card className="p-5">
      {view.state === "not_configured" && (
        <EmptyState icon={Plug} title="AzuraCast is not connected">
          Connect your station under {integrations}.
        </EmptyState>
      )}
      {view.state === "no_key" && (
        <EmptyState icon={KeyRound} title="This needs an API key">
          Add an AzuraCast API key under {integrations}. Public data does not cover station controls.
        </EmptyState>
      )}
      {view.state === "denied" && (
        <EmptyState icon={ShieldAlert} title="Your API key cannot do this">
          Use a key from an AzuraCast account that can manage this station, under {integrations}.
        </EmptyState>
      )}
      {view.state === "error" && <SectionError message={view.message} />}
    </Card>
  );
}

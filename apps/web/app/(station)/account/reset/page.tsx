import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ResetPasswordForm } from "@/components/station/account-forms";
import { AccountShell } from "@/components/station/account-shell";
import { getPublicSite, queryText, type SearchParams } from "@/lib/public-site";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Choose a new password"), robots: { index: false }, referrer: "no-referrer" };
}

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { station, config } = await getPublicSite();
  if (!config.features.accounts) notFound();
  const token = queryText((await searchParams).token, 100);

  return (
    <AccountShell stationName={station.name} title="Choose a new password" description="This signs you out on every other device.">
      <ResetPasswordForm token={token} />
    </AccountShell>
  );
}

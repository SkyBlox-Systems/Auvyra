import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { VerifyEmailButton } from "@/components/station/account-forms";
import { AccountShell } from "@/components/station/account-shell";
import { getPublicSite, queryText, type SearchParams } from "@/lib/public-site";

export const metadata: Metadata = { title: "Confirm your email", robots: { index: false }, referrer: "no-referrer" };

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { station, config } = await getPublicSite();
  if (!config.features.accounts) notFound();
  const token = queryText((await searchParams).token, 100);

  return (
    <AccountShell stationName={station.name} title="Confirm your email" description="One click and your account is ready.">
      <VerifyEmailButton token={token} />
    </AccountShell>
  );
}

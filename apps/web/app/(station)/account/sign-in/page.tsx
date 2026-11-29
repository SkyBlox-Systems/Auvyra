import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SignInForm } from "@/components/station/account-forms";
import { AccountShell } from "@/components/station/account-shell";
import { accountBenefits } from "@/lib/account-benefits";
import { getCurrentListener } from "@/lib/listener-session";
import { getPublicSite } from "@/lib/public-site";
import { isEmailReady } from "@/lib/services/email";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default async function SignInPage() {
  const { db, station, config } = await getPublicSite();
  if (!config.features.accounts) notFound();
  if (await getCurrentListener()) redirect("/account");
  const canReset = await isEmailReady(db, station.id);

  return (
    <AccountShell
      stationName={station.name}
      title="Welcome back"
      description="Sign in to pick up where you left off."
      benefits={accountBenefits(config.features)}
      footer={
        <>
          New here?{" "}
          <Link href="/account/sign-up" className="text-secondary hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <SignInForm canReset={canReset} />
    </AccountShell>
  );
}

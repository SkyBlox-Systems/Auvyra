import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SignUpForm } from "@/components/station/account-forms";
import { AccountShell } from "@/components/station/account-shell";
import { accountBenefits } from "@/lib/account-benefits";
import { getCurrentListener } from "@/lib/listener-session";
import { getPublicSite } from "@/lib/public-site";
import { isEmailReady } from "@/lib/services/email";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Create an account"), robots: { index: false } };
}

export default async function SignUpPage() {
  const t = await getT();
  const { db, station, config } = await getPublicSite();
  if (!config.features.accounts) notFound();
  if (await getCurrentListener()) redirect("/account");
  const confirming = await isEmailReady(db, station.id);

  return (
    <AccountShell
      stationName={station.name}
      title="Create an account"
      description={t("It's free, and takes less than a minute. Save what you love on {station}.", { station: station.name })}
      benefits={accountBenefits(config.features)}
      footer={
        <>
          {t("Already have an account?")}{" "}
          <Link href="/account/sign-in" className="text-secondary hover:underline">
            {t("Sign in")}
          </Link>
        </>
      }
    >
      <SignUpForm confirming={confirming} />
    </AccountShell>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ForgotPasswordForm } from "@/components/station/account-forms";
import { AccountShell } from "@/components/station/account-shell";
import { getPublicSite } from "@/lib/public-site";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Forgot your password"), robots: { index: false } };
}

export default async function ForgotPasswordPage() {
  const t = await getT();
  const { station, config } = await getPublicSite();
  if (!config.features.accounts) notFound();

  return (
    <AccountShell
      stationName={station.name}
      title="Forgot your password?"
      description="We will email you a link to choose a new one."
      footer={
        <Link href="/account/sign-in" className="text-secondary hover:underline">
          {t("Back to sign in")}
        </Link>
      }
    >
      <ForgotPasswordForm />
    </AccountShell>
  );
}

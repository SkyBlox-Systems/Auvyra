import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { safeNextPath } from "@/lib/auth/permissions";
import { readTwoFactorChallenge } from "@/lib/auth/sign-in";
import { VerifyForm } from "./verify-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Two-factor sign-in", robots: { index: false } };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (!(await readTwoFactorChallenge())) redirect("/login");
  const next = safeNextPath((await searchParams).next);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Two-factor sign-in</h1>
      <p className="mt-1 mb-6 text-sm text-muted">Enter the six-digit code from your authenticator app. If you lost your phone, use one of your recovery codes.</p>
      <VerifyForm next={next} />
    </>
  );
}

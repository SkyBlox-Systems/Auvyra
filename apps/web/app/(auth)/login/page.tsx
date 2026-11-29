import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { safeNextPath } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { DEMO_LOGIN, isDemo } from "@/lib/demo/mode";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const db = await getDb();
  if ((await db.users.count()) === 0) redirect("/setup");

  const next = safeNextPath((await searchParams).next);
  if (await getCurrentUser()) redirect(next);

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
      {isDemo() ? (
        <div className="mt-3 mb-6 rounded-md border border-border p-3 text-sm">
          <p className="font-medium">This is the Auvyra demo. Sign in with:</p>
          <p className="mt-1 font-mono select-all">{DEMO_LOGIN.email}</p>
          <p className="font-mono select-all">{DEMO_LOGIN.password}</p>
          <p className="mt-2 text-muted">Change anything you like. It all goes back to how it was at the top of every hour.</p>
        </div>
      ) : (
        <p className="mt-1 mb-6 text-sm text-muted">Public registration is off. Ask your station owner for an account.</p>
      )}
      <LoginForm next={next} />
      {!isDemo() && (
        <p className="mt-6 text-sm text-muted">
          Owner locked out?{" "}
          <Link href="/login/recover" className="text-secondary underline-offset-2 hover:underline">
            Recover the owner account
          </Link>
        </p>
      )}
    </>
  );
}

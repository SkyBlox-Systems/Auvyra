import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { mustSetUpTwoFactor } from "@/lib/services/two-factor";
import { RequiredSetup } from "./required-setup";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Set up two-factor sign-in", robots: { index: false } };

/** Where the team rule sends anyone who has not set up two-factor sign-in yet. */
export default async function RequiredTwoFactorPage() {
  const user = await requireUser();
  const db = await getDb();
  if (!(await mustSetUpTwoFactor(db, user))) redirect("/dashboard");
  const { items } = await db.stations.list({ perPage: 1 });
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Set up two-factor sign-in</h1>
      <p className="mt-1 mb-6 text-sm text-muted">{items[0]?.name ?? "Your station"} asks everyone on the team to sign in with a code from their phone as well as a password. It takes a minute.</p>
      <RequiredSetup station={items[0]?.name ?? "Auvyra"} />
    </>
  );
}

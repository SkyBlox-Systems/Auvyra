"use client";

import { useRouter } from "next/navigation";
import { signOut } from "@/app/dashboard/actions";
import { TwoFactorSetup } from "@/components/dashboard/two-factor-setup";

export function RequiredSetup({ station }: { station: string }) {
  const router = useRouter();
  return (
    <div className="grid gap-6">
      <TwoFactorSetup station={station} finishLabel="Continue to the dashboard" onFinished={() => router.push("/dashboard")} />
      <form action={signOut}>
        <button type="submit" className="text-sm text-muted underline-offset-2 hover:underline">
          Sign out instead
        </button>
      </form>
    </div>
  );
}

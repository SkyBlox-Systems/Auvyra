import type { Metadata } from "next";
import { RecoverForm } from "./recover-form";

export const metadata: Metadata = { title: "Recover the owner account", robots: { index: false } };

export default function RecoverPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Recover the owner account</h1>
      <p className="mt-1 mb-6 text-sm text-muted">
        For an owner who forgot their password or lost their phone. You need the setup token from your server. Anyone else on the team can ask an owner to reset their password or two-factor sign-in.
      </p>
      <RecoverForm />
    </>
  );
}

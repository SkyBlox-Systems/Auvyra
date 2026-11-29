import { Logo } from "@auvyra/ui";
import Link from "next/link";
import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        {/* The logo reads "Auvyra", so the name starts with it. */}
        <Link href="/" aria-label="Auvyra home" className="mb-8 inline-block rounded-md">
          <Logo />
        </Link>
        {children}
      </div>
    </main>
  );
}

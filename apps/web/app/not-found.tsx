import { Button, Logo } from "@auvyra/ui";
import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-start justify-center gap-6 px-6 sm:px-[12vw]">
      <Logo />
      <div>
        <p className="font-mono text-sm text-secondary">404 · No signal</p>
        <h1 className="mt-2 text-4xl font-semibold tracking-tight">Nothing on this frequency.</h1>
      </div>
      <Button asChild variant="secondary">
        <Link href="/">Back to the homepage</Link>
      </Button>
    </main>
  );
}

"use client";

import { Button } from "@auvyra/ui";

export default function StationError({ reset }: { reset: () => void }) {
  return (
    <div className="mx-auto max-w-2xl px-4 py-20 sm:px-0">
      <h1 className="text-4xl font-semibold tracking-tight">This page is having trouble.</h1>
      <p className="mt-3 text-muted">Please try again in a moment.</p>
      <Button variant="secondary" className="mt-6" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}

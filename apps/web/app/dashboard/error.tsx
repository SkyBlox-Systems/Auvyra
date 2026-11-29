"use client";

import { Button } from "@auvyra/ui";

export default function DashboardError({ reset }: { reset: () => void }) {
  return (
    <div className="max-w-md py-12">
      <h1 className="text-2xl font-semibold tracking-tight">This page could not load.</h1>
      <p className="mt-2 text-sm text-muted">
        The server hit a problem. If it continues, check that the database is reachable and review the server logs.
      </p>
      <Button variant="secondary" className="mt-6" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}

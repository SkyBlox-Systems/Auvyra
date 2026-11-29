"use client";

import { Button, Input, Label } from "@auvyra/ui";
import Link from "next/link";
import { useState, useTransition } from "react";
import { recoverOwnerAction } from "./actions";
import type { RecoveryOutcome } from "@/lib/services/recovery";

export function RecoverForm() {
  const [values, setValues] = useState({ token: "", email: "" });
  const [result, setResult] = useState<RecoveryOutcome | null>(null);
  const [pending, startTransition] = useTransition();

  if (result?.ok && result.temporaryPassword) {
    return (
      <div className="grid gap-4">
        <div role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm">
          <p className="font-medium">Temporary password</p>
          <code className="mt-1 block font-mono text-base break-all select-all" data-testid="temporary-password">
            {result.temporaryPassword}
          </code>
          <p className="mt-1 text-muted">Sign in with it, then choose a new password under Your account. Two-factor sign-in is off until you set it up again. This is not shown again.</p>
        </div>
        <Button asChild>
          <Link href="/login">Sign in</Link>
        </Button>
      </div>
    );
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => setResult(await recoverOwnerAction(values)));
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="token">Setup token</Label>
        <Input id="token" type="password" autoComplete="off" value={values.token} onChange={(event) => setValues({ ...values, token: event.target.value })} required />
        <p className="text-xs text-muted">SETUP_TOKEN, from the .env file on your server.</p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="email">Owner email</Label>
        <Input id="email" type="email" autoComplete="username" value={values.email} onChange={(event) => setValues({ ...values, email: event.target.value })} required />
      </div>
      {result && !result.ok && (
        <p role="alert" className="text-sm text-danger">
          {result.message}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Checking…" : "Recover account"}
      </Button>
      <Link href="/login" className="text-sm text-muted underline-offset-2 hover:underline">
        Back to sign in
      </Link>
    </form>
  );
}

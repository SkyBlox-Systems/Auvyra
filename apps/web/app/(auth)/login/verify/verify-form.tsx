"use client";

import { Button, Input, Label } from "@auvyra/ui";
import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { verifySignInCode } from "./actions";

export function VerifyForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(verifySignInCode, { error: null });
  const [recovery, setRecovery] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <input type="hidden" name="next" value={next} />
      <div className="grid gap-1.5">
        <Label htmlFor="code">{recovery ? "Recovery code" : "Authentication code"}</Label>
        {recovery ? (
          <Input key="recovery" id="code" name="code" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="xxxxx-xxxxx" required autoFocus />
        ) : (
          <Input key="code" id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} placeholder="123456" required autoFocus />
        )}
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Checking…" : "Verify"}
      </Button>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <button type="button" className="text-secondary underline-offset-2 hover:underline" onClick={() => setRecovery(!recovery)}>
          {recovery ? "Use a code from your app" : "Use a recovery code"}
        </button>
        <Link href="/login" className="text-muted underline-offset-2 hover:underline">
          Start again
        </Link>
      </div>
    </form>
  );
}

"use client";

import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input } from "@auvyra/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { disableTwoFactorAction, replaceRecoveryCodesAction } from "@/app/dashboard/security-actions";
import type { FormResult } from "@/lib/forms";
import { RecoveryCodes, TwoFactorSetup } from "./two-factor-setup";
import { Field } from "./ui";

export function TwoFactorCard({ enabled, since, recoveryLeft, required, station }: { enabled: boolean; since: string | null; recoveryLeft: number; required: boolean; station: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "codes" | "off">("idle");
  const [values, setValues] = useState({ password: "", code: "" });
  const [result, setResult] = useState<FormResult | null>(null);
  const [newCodes, setNewCodes] = useState<string[] | null>(null);
  /** Turned on here, while the recovery codes are still on screen and the page has not refreshed yet. */
  const [justEnabled, setJustEnabled] = useState(false);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};

  const reset = () => {
    setMode("idle");
    setValues({ password: "", code: "" });
    setResult(null);
  };

  return (
    <Card className="mt-4 max-w-md">
      <CardHeader className="flex-row items-center justify-between gap-3">
        <CardTitle>Two-factor sign-in</CardTitle>
        {enabled || justEnabled ? <Badge variant="success">On</Badge> : <Badge>Off</Badge>}
      </CardHeader>
      <CardContent className="grid gap-4">
        {!enabled ? (
          <>
            {!justEnabled && <p className="text-sm text-muted">Sign in with your password and a code from your phone, so a stolen password is not enough to get in.</p>}
            <TwoFactorSetup
              station={station}
              onEnabled={() => setJustEnabled(true)}
              onFinished={() => {
                setJustEnabled(false);
                router.refresh();
              }}
            />
          </>
        ) : (
          <>
            <p className="text-sm text-muted">
              On since {since ? new Date(since).toLocaleDateString(undefined, { dateStyle: "medium" }) : "earlier"}. You have {recoveryLeft} recovery {recoveryLeft === 1 ? "code" : "codes"} left
              {recoveryLeft <= 3 ? ", so make new ones soon." : "."}
            </p>
            {newCodes && <RecoveryCodes codes={newCodes} station={station} />}
            {mode === "idle" && (
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => setMode("codes")}>
                  Make new recovery codes
                </Button>
                {required ? (
                  <p className="text-xs text-muted">Your station requires two-factor sign-in, so it cannot be turned off.</p>
                ) : (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setMode("off")}>
                    Turn off
                  </Button>
                )}
              </div>
            )}
            {mode !== "idle" && (
              <form
                className="grid gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  startTransition(async () => {
                    if (mode === "codes") {
                      const outcome = await replaceRecoveryCodesAction(values.code);
                      setResult(outcome);
                      if (outcome.ok && outcome.recoveryCodes) {
                        setNewCodes(outcome.recoveryCodes);
                        reset();
                        router.refresh();
                      }
                    } else {
                      const outcome = await disableTwoFactorAction(values);
                      setResult(outcome);
                      if (outcome.ok) {
                        reset();
                        setNewCodes(null);
                        router.refresh();
                      }
                    }
                  });
                }}
              >
                <p className="text-sm">{mode === "codes" ? "Your old recovery codes stop working as soon as you make new ones." : "To turn it off, confirm it is you."}</p>
                {mode === "off" && (
                  <Field label="Your password" error={errors.password}>
                    <Input type="password" autoComplete="current-password" value={values.password} onChange={(event) => setValues({ ...values, password: event.target.value })} required />
                  </Field>
                )}
                <Field label="Code from your app" error={errors.code}>
                  <Input inputMode="numeric" autoComplete="one-time-code" maxLength={mode === "off" ? 40 : 7} value={values.code} onChange={(event) => setValues({ ...values, code: event.target.value })} required />
                </Field>
                {result && !result.ok && result.message && (
                  <p role="alert" className="text-sm text-danger">
                    {result.message}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" variant={mode === "off" ? "destructive" : "default"} disabled={pending}>
                    {pending ? "Checking…" : mode === "codes" ? "Make new codes" : "Turn off two-factor sign-in"}
                  </Button>
                  <Button type="button" variant="ghost" disabled={pending} onClick={reset}>
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

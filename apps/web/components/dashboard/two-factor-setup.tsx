"use client";

import { Button, Input } from "@auvyra/ui";
import { Copy, Download, ShieldCheck } from "lucide-react";
import { useState, useTransition } from "react";
import { beginTwoFactorSetupAction, confirmTwoFactorSetupAction, type SetupStart } from "@/app/dashboard/security-actions";
import type { FormResult } from "@/lib/forms";
import { Field } from "./ui";

/** Shown once. Copy and download are both offered, because a code nobody kept is no use. */
export function RecoveryCodes({ codes, station }: { codes: string[]; station: string }) {
  const [copied, setCopied] = useState(false);
  const text = `Recovery codes for ${station}\nEach code works once. Keep them somewhere safe.\n\n${codes.join("\n")}\n`;
  return (
    <div role="status" className="grid gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4">
      <div>
        <p className="text-sm font-medium">Save your recovery codes</p>
        <p className="mt-1 text-sm text-muted">If you lose your phone, each of these lets you sign in once. They will not be shown again.</p>
      </div>
      <ul aria-label="Recovery codes" className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-sm">
        {codes.map((code) => (
          <li key={code} className="select-all">
            {code}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => {
            void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => undefined);
          }}
        >
          <Copy aria-hidden="true" /> {copied ? "Copied" : "Copy"}
        </Button>
        <Button asChild variant="secondary" size="sm">
          <a href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`} download="recovery-codes.txt">
            <Download aria-hidden="true" /> Download
          </a>
        </Button>
      </div>
    </div>
  );
}

type Stage = { step: "start" } | { step: "scan"; secret: string; qr: string } | { step: "codes"; codes: string[] };

/** Set up in three steps: scan the code, prove it worked with a code from the app, then keep the recovery codes. */
export function TwoFactorSetup({
  station,
  onFinished,
  onEnabled,
  finishLabel = "Done",
}: {
  station: string;
  onFinished: () => void;
  /** As soon as it is on, before the recovery codes are put away. */
  onEnabled?: () => void;
  finishLabel?: string;
}) {
  const [stage, setStage] = useState<Stage>({ step: "start" });
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();

  const begin = () =>
    startTransition(async () => {
      const started: SetupStart = await beginTwoFactorSetupAction();
      if ("ok" in started) setResult(started);
      else {
        setResult(null);
        setStage({ step: "scan", secret: started.secret, qr: started.qr });
      }
    });

  if (stage.step === "start") {
    return (
      <div className="grid gap-3">
        <p className="text-sm text-muted">You will need an authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator, 1Password or Authy.</p>
        <Button type="button" className="w-fit" disabled={pending} onClick={begin}>
          <ShieldCheck aria-hidden="true" /> {pending ? "Starting…" : "Set up two-factor sign-in"}
        </Button>
        {result?.message && (
          <p role="alert" className="text-sm text-danger">
            {result.message}
          </p>
        )}
      </div>
    );
  }

  if (stage.step === "codes") {
    return (
      <div className="grid gap-3">
        <p className="text-sm font-medium text-success">Two-factor sign-in is on.</p>
        <RecoveryCodes codes={stage.codes} station={station} />
        <Button type="button" className="w-fit" onClick={onFinished}>
          {finishLabel}
        </Button>
      </div>
    );
  }

  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const outcome = await confirmTwoFactorSetupAction({ code, password });
          setResult(outcome);
          if (outcome.ok && outcome.recoveryCodes) {
            setPassword("");
            setStage({ step: "codes", codes: outcome.recoveryCodes });
            onEnabled?.();
          }
        });
      }}
    >
      <ol className="grid list-decimal gap-1 pl-5 text-sm text-muted">
        <li>Open your authenticator app and add an account.</li>
        <li>Scan this QR code, or type the key below it.</li>
        <li>Enter the six-digit code the app shows.</li>
      </ol>
      {/* eslint-disable-next-line @next/next/no-img-element -- a QR code made on the server, as a data address */}
      <img src={stage.qr} alt="QR code for your authenticator app" width={176} height={176} className="rounded-md bg-white" />
      <div>
        <p className="text-xs text-muted">Or type this key:</p>
        <code className="mt-1 block font-mono text-sm break-all select-all" aria-label="Key for your authenticator app">
          {stage.secret}
        </code>
      </div>
      <Field label="Code from your app" error={errors.code}>
        <Input value={code} onChange={(event) => setCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123456" required />
      </Field>
      <Field label="Your password" hint="To confirm it is you." error={errors.password}>
        <Input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required />
      </Field>
      {result && !result.ok && result.message && (
        <p role="alert" className="text-sm text-danger">
          {result.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Checking…" : "Turn on"}
        </Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={() => setStage({ step: "start" })}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

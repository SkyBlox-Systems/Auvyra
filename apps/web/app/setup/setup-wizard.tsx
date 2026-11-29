"use client";

import { Button, Card, cn, Input, Logo, Select, Textarea } from "@auvyra/ui";
import { CircleAlert, CircleCheck, CircleX, Loader2, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { Field } from "@/components/dashboard/ui";
import { saveConnection, testConnection, type StationOption, type TestResult } from "@/app/dashboard/integrations/actions";
import type { FormResult } from "@/lib/forms";
import type { SystemCheck, SystemReport } from "@/lib/setup";
import { checkSetupToken, createOwner, finishSetup, saveSetupBranding } from "./actions";

const STEPS = [
  "Welcome",
  "System check",
  "Database",
  "Owner account",
  "Station identity",
  "Connect AzuraCast",
  "Select station",
  "Appearance",
  "Finish",
];

/** Which step shows each field, so a server-side error can send you back to it. */
const FIELD_STEPS: Record<string, number> = { token: 1, name: 4, email: 4, password: 4, stationName: 5, description: 5, timezone: 5 };

interface Branding {
  logoUrl: string;
  primaryColor: string;
  accentColor: string;
}

function StepRail({ step }: { step: number }) {
  return (
    <ol className="mt-10 hidden gap-2 lg:grid">
      {STEPS.map((label, index) => {
        const number = index + 1;
        return (
          <li
            key={label}
            aria-current={number === step ? "step" : undefined}
            className={cn("flex items-center gap-3 text-sm", number === step ? "text-foreground" : number < step ? "text-secondary" : "text-muted")}
          >
            <span
              className={cn(
                "grid size-6 place-items-center rounded-full border font-mono text-[11px]",
                number === step ? "border-primary bg-primary text-primary-foreground" : number < step ? "border-secondary/50" : "border-border-strong",
              )}
            >
              {number}
            </span>
            {label}
          </li>
        );
      })}
    </ol>
  );
}

function Screen({ title, description, children, footer }: { title: string; description?: ReactNode; children?: ReactNode; footer: ReactNode }) {
  return (
    <Card className="p-6">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      {children && <div className="mt-5 grid gap-4">{children}</div>}
      <div className="mt-6 flex flex-wrap items-center gap-2">{footer}</div>
    </Card>
  );
}

const checkIcons = {
  pass: <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />,
  warn: <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />,
  fail: <CircleX className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden="true" />,
};

function CheckList({ checks }: { checks: SystemCheck[] }) {
  return (
    <ul className="grid gap-3">
      {checks.map((check) => (
        <li key={check.label} className="flex gap-2.5 text-sm">
          {checkIcons[check.status]}
          <span>
            <span className="block font-medium">{check.label}</span>
            <span className="block text-muted">{check.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function StationStep({
  result,
  onSaved,
  onBack,
  baseUrl,
  apiKey,
}: {
  result: Extract<TestResult, { ok: true }>;
  onSaved: () => void;
  onBack: () => void;
  baseUrl: string;
  apiKey: string;
}) {
  const [stationId, setStationId] = useState(result.stations[0]?.id ?? 0);
  const selected: StationOption | undefined = result.stations.find((station) => station.id === stationId);
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const stream = streamUrl ?? selected?.streams[0]?.url ?? "";

  function save() {
    startTransition(async () => {
      const outcome = await saveConnection({ baseUrl, apiKey, azuracastStationId: stationId, streamUrl: stream || null });
      if (outcome.ok) onSaved();
      else setError(outcome.message);
    });
  }

  return (
    <Screen
      title="Select your station"
      description="You can change this later under Integrations."
      footer={
        <>
          <Button variant="ghost" onClick={onBack}>
            Back
          </Button>
          <Button onClick={save} disabled={pending || !selected}>
            {pending ? "Saving…" : "Save and continue"}
          </Button>
          {error && (
            <p role="alert" className="w-full text-sm text-danger">
              {error}
            </p>
          )}
        </>
      }
    >
      <Field label="Station">
        <Select
          value={stationId}
          onChange={(event) => {
            setStationId(Number(event.target.value));
            setStreamUrl(null);
          }}
        >
          {result.stations.map((station) => (
            <option key={station.id} value={station.id}>
              {station.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Preferred stream">
        <Select value={stream} onChange={(event) => setStreamUrl(event.target.value)}>
          {selected?.streams.map((option) => (
            <option key={option.url} value={option.url}>
              {[option.label, option.bitrate && `${option.bitrate} kbps`].filter(Boolean).join(" · ")}
            </option>
          ))}
        </Select>
      </Field>
    </Screen>
  );
}

export function SetupWizard({ startStep, timezones, branding }: { startStep: number; timezones: string[]; branding: Branding | null }) {
  const router = useRouter();
  const [step, setStep] = useState(startStep);
  const [pending, startTransition] = useTransition();

  const [token, setToken] = useState("");
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [report, setReport] = useState<SystemReport | null>(null);

  const [owner, setOwner] = useState({ name: "", email: "", password: "" });
  const [identity, setIdentity] = useState({ stationName: "", description: "", timezone: "UTC" });
  const [createResult, setCreateResult] = useState<FormResult | null>(null);
  const fields = createResult && !createResult.ok ? (createResult.fields ?? {}) : {};

  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [connection, setConnection] = useState<TestResult | null>(null);
  const [connected, setConnected] = useState(false);

  const [look, setLook] = useState<Branding>(branding ?? { logoUrl: "", primaryColor: "#8B5CF6", accentColor: "#A78BFA" });
  const [lookResult, setLookResult] = useState<FormResult | null>(null);

  // The browser's zone is only known here, so it is applied after the first render.
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timezones.includes(zone)) {
      const timer = setTimeout(() => setIdentity((current) => ({ ...current, timezone: zone })), 0);
      return () => clearTimeout(timer);
    }
  }, [timezones]);

  function verifyToken(event: React.FormEvent) {
    event.preventDefault();
    setTokenError(null);
    startTransition(async () => {
      const outcome = await checkSetupToken(token);
      if (!outcome.ok) {
        setTokenError(outcome.message);
        return;
      }
      setReport(outcome.report);
      setStep(2);
    });
  }

  function create(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const outcome = await createOwner({ token, ...owner, ...identity });
      setCreateResult(outcome);
      if (outcome.ok) {
        setStep(6);
        return;
      }
      const firstField = Object.keys(outcome.fields ?? {})[0];
      if (firstField && FIELD_STEPS[firstField]) setStep(FIELD_STEPS[firstField]);
    });
  }

  function test(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const outcome = await testConnection(baseUrl, apiKey);
      setConnection(outcome);
      if (outcome.ok && outcome.stations.length > 0) setStep(7);
    });
  }

  function saveLook(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const outcome = await saveSetupBranding(look);
      setLookResult(outcome);
      if (outcome.ok) setStep(9);
    });
  }

  function finish() {
    startTransition(async () => {
      await finishSetup();
      router.replace("/dashboard");
    });
  }

  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl gap-10 px-4 py-10 lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-center lg:px-8">
      <div>
        <Logo />
        <p className="mt-3 text-sm text-muted lg:hidden">
          Step {step} of {STEPS.length}: {STEPS[step - 1]}
        </p>
        <StepRail step={step} />
      </div>

      <div className="min-w-0">
        {step === 1 && (
          <form onSubmit={verifyToken}>
            <Screen
              title="Welcome to Auvyra"
              description="A few steps and your station is ready. Start with the setup token from your .env file, which proves you control this server."
              footer={
                <>
                  <Button type="submit" disabled={pending || !token}>
                    {pending ? "Checking…" : "Begin"}
                  </Button>
                  {tokenError && (
                    <p role="alert" className="w-full text-sm text-danger">
                      {tokenError}
                    </p>
                  )}
                </>
              }
            >
              <Field label="Setup token" hint="The SETUP_TOKEN value." error={fields.token}>
                <Input required autoFocus type="password" autoComplete="off" value={token} onChange={(event) => setToken(event.target.value)} />
              </Field>
            </Screen>
          </form>
        )}

        {step === 2 && report && (
          <Screen
            title="System check"
            footer={
              <>
                <Button variant="ghost" onClick={() => setStep(1)}>
                  Back
                </Button>
                <Button onClick={() => setStep(3)}>Continue</Button>
              </>
            }
          >
            <CheckList checks={report.system} />
          </Screen>
        )}

        {step === 3 && report && (
          <Screen
            title="Database"
            description="Connection details come from your environment, so they never pass through this page."
            footer={
              <>
                <Button variant="ghost" onClick={() => setStep(2)}>
                  Back
                </Button>
                <Button onClick={() => setStep(4)} disabled={!report.ready}>
                  Continue
                </Button>
                {!report.ready && (
                  <p role="alert" className="w-full text-sm text-danger">
                    Fix the failed checks, restart Auvyra and start again.
                  </p>
                )}
              </>
            }
          >
            <CheckList checks={report.database} />
          </Screen>
        )}

        {step === 4 && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setStep(5);
            }}
          >
            <Screen
              title="Create your owner account"
              description="The owner has full control, and this can only be done once."
              footer={
                <>
                  <Button type="button" variant="ghost" onClick={() => setStep(3)}>
                    Back
                  </Button>
                  <Button type="submit">Continue</Button>
                </>
              }
            >
              <Field label="Your name" error={fields.name}>
                <Input required autoFocus name="name" autoComplete="name" maxLength={120} value={owner.name} onChange={(event) => setOwner({ ...owner, name: event.target.value })} />
              </Field>
              <Field label="Email" error={fields.email}>
                <Input required name="email" type="email" autoComplete="username" value={owner.email} onChange={(event) => setOwner({ ...owner, email: event.target.value })} />
              </Field>
              <Field label="Password" hint="At least 12 characters." error={fields.password}>
                <Input required name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} value={owner.password} onChange={(event) => setOwner({ ...owner, password: event.target.value })} />
              </Field>
            </Screen>
          </form>
        )}

        {step === 5 && (
          <form onSubmit={create}>
            <Screen
              title="Name your station"
              footer={
                <>
                  <Button type="button" variant="ghost" onClick={() => setStep(4)}>
                    Back
                  </Button>
                  <Button type="submit" disabled={pending}>
                    {pending ? "Creating…" : "Create account and station"}
                  </Button>
                  {createResult && !createResult.ok && createResult.message && (
                    <p role="alert" className="w-full text-sm text-danger">
                      {createResult.message}
                    </p>
                  )}
                </>
              }
            >
              <Field label="Station name" error={fields.stationName}>
                <Input required autoFocus name="stationName" maxLength={120} value={identity.stationName} onChange={(event) => setIdentity({ ...identity, stationName: event.target.value })} />
              </Field>
              <Field label="Description" hint="Optional." error={fields.description}>
                <Textarea maxLength={500} value={identity.description} onChange={(event) => setIdentity({ ...identity, description: event.target.value })} />
              </Field>
              <Field label="Time zone" error={fields.timezone}>
                <Select name="timezone" value={identity.timezone} onChange={(event) => setIdentity({ ...identity, timezone: event.target.value })}>
                  {timezones.map((zone) => (
                    <option key={zone}>{zone}</option>
                  ))}
                </Select>
              </Field>
            </Screen>
          </form>
        )}

        {step === 6 && (
          <form onSubmit={test}>
            <Screen
              title="Connect AzuraCast"
              description="Optional for now. Without it, Auvyra still runs but has no live data."
              footer={
                <>
                  <Button type="submit" disabled={pending || !baseUrl}>
                    {pending && <Loader2 className="animate-spin" />}
                    {pending ? "Testing…" : "Test connection"}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setStep(8)}>
                    Skip for now
                  </Button>
                </>
              }
            >
              <Field label="AzuraCast URL">
                <Input id="baseUrl" type="url" placeholder="https://radio.example.com" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} />
              </Field>
              <Field label="API key" hint="Optional. Needed for full song history.">
                <Input id="apiKey" type="password" autoComplete="off" value={apiKey} onChange={(event) => setApiKey(event.target.value)} />
              </Field>
              {connection && !connection.ok && (
                <p role="alert" className="flex items-start gap-2 text-sm text-danger">
                  <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  {connection.message}
                </p>
              )}
              {connection?.ok && connection.stations.length === 0 && (
                <p className="text-sm text-muted">This server has no public stations. Make one public in AzuraCast and test again.</p>
              )}
            </Screen>
          </form>
        )}

        {step === 7 && connection?.ok && (
          <StationStep
            result={connection}
            baseUrl={baseUrl}
            apiKey={apiKey}
            onBack={() => setStep(6)}
            onSaved={() => {
              setConnected(true);
              setStep(8);
            }}
          />
        )}

        {step === 8 && (
          <form onSubmit={saveLook}>
            <Screen
              title="Choose your look"
              description="These style your public website. You can refine them later under Appearance."
              footer={
                <>
                  <Button type="submit" disabled={pending}>
                    {pending ? "Saving…" : "Continue"}
                  </Button>
                  {lookResult && !lookResult.ok && (
                    <p role="alert" className="w-full text-sm text-danger">
                      {lookResult.message}
                    </p>
                  )}
                </>
              }
            >
              <Field label="Logo URL" hint="Optional." error={lookResult && !lookResult.ok ? lookResult.fields?.logoUrl : undefined}>
                <Input type="url" placeholder="https://" value={look.logoUrl} onChange={(event) => setLook({ ...look, logoUrl: event.target.value })} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Primary color">
                  <Input type="color" className="p-1" value={look.primaryColor} onChange={(event) => setLook({ ...look, primaryColor: event.target.value })} />
                </Field>
                <Field label="Accent color">
                  <Input type="color" className="p-1" value={look.accentColor} onChange={(event) => setLook({ ...look, accentColor: event.target.value })} />
                </Field>
              </div>
              <div className="flex items-center gap-3 rounded-lg border border-border p-4" aria-hidden="true">
                <span className="grid size-10 place-items-center rounded-md text-sm font-semibold text-background" style={{ background: look.primaryColor }}>
                  FM
                </span>
                <span>
                  <span className="block text-sm font-medium" style={{ color: look.accentColor }}>
                    Now playing
                  </span>
                  <span className="block text-xs text-muted">How your colors pair</span>
                </span>
              </div>
            </Screen>
          </form>
        )}

        {step === 9 && (
          <Screen
            title="You are ready"
            description="Your dashboard is set up."
            footer={
              <Button onClick={finish} disabled={pending}>
                {pending ? "Finishing…" : "Go to the dashboard"}
              </Button>
            }
          >
            <ul className="grid gap-2 text-sm">
              <li className="flex items-center gap-2">
                <CircleCheck className="size-4 text-success" aria-hidden="true" /> Owner account and station created
              </li>
              <li className="flex items-center gap-2">
                {connected ? <CircleCheck className="size-4 text-success" aria-hidden="true" /> : <CircleAlert className="size-4 text-warning" aria-hidden="true" />}
                {connected ? "AzuraCast connected" : "AzuraCast skipped. Connect it any time under Integrations."}
              </li>
            </ul>
            <a href="/" target="_blank" rel="noopener" className="w-fit text-sm text-secondary underline underline-offset-2">
              View your public website
            </a>
          </Screen>
        )}
      </div>
    </main>
  );
}

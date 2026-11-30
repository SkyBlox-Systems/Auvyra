"use client";

import { Button, cn, Input, Textarea } from "@auvyra/ui";
import { CircleCheck } from "lucide-react";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { enterCompetitionAction, sendCommentAction, sendShoutoutAction, subscribeAction, votePollAction } from "@/app/(station)/listener-actions";
import { Field } from "@/components/dashboard/ui";
import type { FormResult } from "@/lib/forms";
import type { PollResults } from "@/lib/services/community";
import { useAccount } from "./account-context";
import { useT } from "@/components/station/i18n";

/** A trap for bots. People never see or reach it. */
function Honeypot({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div aria-hidden="true" className="absolute -left-[9999px]">
      <label>
        Website
        <input name="website" tabIndex={-1} autoComplete="off" value={value} onChange={(event) => onChange(event.target.value)} />
      </label>
    </div>
  );
}

function Sent({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-success">
      <CircleCheck className="size-5 shrink-0" aria-hidden="true" /> {children}
    </p>
  );
}

function Problem({ result }: { result: FormResult | null }) {
  if (!result || result.ok || !result.message) return null;
  return (
    <p role="alert" className="text-sm text-danger">
      {result.message}
    </p>
  );
}

function useForm<Values extends Record<string, unknown>>(initial: Values, submit: (values: Values) => Promise<FormResult>) {
  const [values, setValues] = useState(initial);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const set = <Key extends keyof Values>(key: Key, value: Values[Key]) => setValues((current) => ({ ...current, [key]: value }));
  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    startTransition(async () => setResult(await submit(values)));
  };
  return { values, set, result, pending, errors, onSubmit };
}

export function PollCard({ initial }: { initial: PollResults }) {
  const t = useT();
  const [poll, setPoll] = useState(initial);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const showResults = poll.voted !== null || !poll.open;

  function vote(optionId: string) {
    startTransition(async () => {
      const outcome = await votePollAction(poll.id, optionId);
      if (outcome.results) setPoll(outcome.results);
      setMessage(outcome.ok ? null : (outcome.message ?? t("That did not work.")));
    });
  }

  return (
    <div className="site-card grid gap-3 rounded-lg border border-border bg-surface p-4">
      <h3 className="font-display font-semibold tracking-tight">{poll.question}</h3>
      {showResults ? (
        <ul className="grid gap-2">
          {poll.options.map((option) => (
            <li key={option.id}>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className={cn("min-w-0", poll.voted === option.id && "font-semibold")}>
                  {option.label}
                  {poll.voted === option.id && ` ${t("(your vote)")}`}
                </span>
                <span className="shrink-0 text-muted tabular-nums">{option.percent}%</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-elevated">
                <div className="h-full rounded-full bg-primary transition-[width] duration-700" style={{ width: `${option.percent}%` }} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="grid gap-1.5">
          {poll.options.map((option) => (
            <li key={option.id}>
              <Button type="button" variant="secondary" className="h-auto min-h-10 w-full justify-start py-2 text-left whitespace-normal" disabled={pending} onClick={() => vote(option.id)}>
                {option.label}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted tabular-nums">
        {poll.total === 1 ? t("1 vote") : t("{count} votes", { count: poll.total })}
        {!poll.open && ` · ${t("Closed")}`}
      </p>
      {message && (
        <p role="alert" className="text-sm text-danger">
          {message}
        </p>
      )}
    </div>
  );
}

export function ShoutoutForm() {
  const t = useT();
  const account = useAccount();
  const form = useForm({ name: account?.name ?? "", message: "", website: "" }, sendShoutoutAction);
  if (form.result?.ok) return <Sent>{form.result.message ?? t("Thanks. Your shoutout is on its way to the team.")}</Sent>;
  return (
    <form className="relative grid gap-3" onSubmit={form.onSubmit}>
      <Field label={t("Your name")} error={form.errors.name}>
        <Input required maxLength={60} autoComplete="given-name" value={form.values.name} onChange={(event) => form.set("name", event.target.value)} />
      </Field>
      <Field label={t("Your shoutout")} hint={t("{count} characters left", { count: 280 - form.values.message.length })} error={form.errors.message}>
        <Textarea required rows={3} maxLength={280} value={form.values.message} onChange={(event) => form.set("message", event.target.value)} />
      </Field>
      <Honeypot value={form.values.website} onChange={(value) => form.set("website", value)} />
      <Problem result={form.result} />
      <Button type="submit" disabled={form.pending} className="w-fit">
        {form.pending ? t("Sending…") : t("Send shoutout")}
      </Button>
    </form>
  );
}

export function CommentForm({ kind, id }: { kind: "news" | "articles"; id: string }) {
  const t = useT();
  const account = useAccount();
  const form = useForm({ name: account?.name ?? "", body: "", website: "" }, (values) => sendCommentAction(kind, id, values));
  if (form.result?.ok) return <Sent>{form.result.message ?? t("Thanks for commenting.")}</Sent>;
  return (
    <form className="relative grid gap-3" onSubmit={form.onSubmit}>
      <Field label={t("Your name")} error={form.errors.name}>
        <Input required maxLength={60} autoComplete="given-name" value={form.values.name} onChange={(event) => form.set("name", event.target.value)} />
      </Field>
      <Field label={t("Your comment")} error={form.errors.body}>
        <Textarea required rows={3} maxLength={1000} value={form.values.body} onChange={(event) => form.set("body", event.target.value)} />
      </Field>
      <Honeypot value={form.values.website} onChange={(value) => form.set("website", value)} />
      <Problem result={form.result} />
      <Button type="submit" variant="secondary" disabled={form.pending} className="w-fit">
        {form.pending ? t("Sending…") : t("Post comment")}
      </Button>
    </form>
  );
}

export function NewsletterForm({ stationName }: { stationName: string }) {
  const t = useT();
  const form = useForm({ email: "", consent: false, website: "" }, subscribeAction);
  if (form.result?.ok) return <Sent>{form.result.message ?? t("Thanks for signing up.")}</Sent>;
  return (
    <form className="relative grid gap-2" onSubmit={form.onSubmit}>
      <Field label={t("Email")} error={form.errors.email}>
        <Input required type="email" autoComplete="email" value={form.values.email} onChange={(event) => form.set("email", event.target.value)} />
      </Field>
      <label className="flex items-start gap-2 text-xs text-muted">
        <input type="checkbox" required className="mt-0.5 size-4 accent-primary" checked={form.values.consent} onChange={(event) => form.set("consent", event.target.checked)} />
        {t("I am happy to get emails from {station}.", { station: stationName })}
      </label>
      {form.errors.consent && <p className="text-sm text-danger">{form.errors.consent}</p>}
      <Honeypot value={form.values.website} onChange={(value) => form.set("website", value)} />
      <Problem result={form.result} />
      <Button type="submit" variant="secondary" disabled={form.pending} className="w-fit">
        {form.pending ? t("Signing up…") : t("Sign up")}
      </Button>
    </form>
  );
}

export function CompetitionEntryForm({ id, question }: { id: string; question: string }) {
  const t = useT();
  const form = useForm({ name: "", email: "", answer: "", website: "" }, (values) => enterCompetitionAction(id, values));
  if (form.result?.ok) return <Sent>{form.result.message ?? t("You are in. Good luck!")}</Sent>;
  return (
    <form className="relative grid gap-3" onSubmit={form.onSubmit}>
      <Field label={t("Your name")} error={form.errors.name}>
        <Input required maxLength={120} autoComplete="name" value={form.values.name} onChange={(event) => form.set("name", event.target.value)} />
      </Field>
      <Field label={t("Email")} hint={t("So we can tell you if you win.")} error={form.errors.email}>
        <Input required type="email" autoComplete="email" value={form.values.email} onChange={(event) => form.set("email", event.target.value)} />
      </Field>
      {question && (
        <Field label={question} error={form.errors.answer}>
          <Input required maxLength={1000} value={form.values.answer} onChange={(event) => form.set("answer", event.target.value)} />
        </Field>
      )}
      <Honeypot value={form.values.website} onChange={(value) => form.set("website", value)} />
      <Problem result={form.result} />
      <Button type="submit" disabled={form.pending} className="w-fit">
        {form.pending ? t("Entering…") : t("Enter now")}
      </Button>
    </form>
  );
}

const UNITS = [
  { label: "Days", seconds: 86_400 },
  { label: "Hours", seconds: 3600 },
  { label: "Mins", seconds: 60 },
  { label: "Secs", seconds: 1 },
];

/** Blank on the server, because the time left depends on when the browser renders it. */
export function Countdown({ target, doneText = "" }: { target: string; doneText?: string }) {
  const t = useT();
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);

  const end = new Date(target).getTime();
  if (Number.isNaN(end)) return null;
  const left = now === null ? null : Math.max(0, Math.floor((end - now) / 1000));
  if (left === 0) return doneText ? <p className="text-center font-display text-2xl font-semibold tracking-tight">{doneText}</p> : null;

  const values = UNITS.map((unit, index) => (left === null ? null : Math.floor((index === 0 ? left : left % UNITS[index - 1]!.seconds) / unit.seconds)));
  // Minutes and seconds always show; days and hours only once they matter.
  const first = left === null ? 0 : Math.min(2, values.findIndex((value) => value !== 0) === -1 ? 2 : values.findIndex((value) => value !== 0));
  const shown = UNITS.map((unit, index) => ({ unit, value: values[index] ?? null })).slice(first);
  return (
    <dl className="mx-auto grid max-w-md gap-2 text-center" style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }} aria-live="off">
      {shown.map(({ unit, value }) => {
        return (
          <div key={unit.label} className="site-card rounded-lg border border-border bg-surface px-1 py-2">
            <dd className="font-display text-2xl font-semibold tabular-nums">{value === null ? "–" : String(value).padStart(2, "0")}</dd>
            <dt className="text-xs tracking-wide text-muted uppercase">{t(unit.label)}</dt>
          </div>
        );
      })}
    </dl>
  );
}

/** The station's time always shows. A listener elsewhere also sees it in their own time. */
export function LocalTime({ iso, timezone }: { iso: string; timezone: string }) {
  const t = useT();
  const [own, setOwn] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const format = (timeZone: string) => new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(new Date(iso));
      if (format(zone) !== format(timezone)) setOwn(format(zone));
    }, 0);
    return () => clearTimeout(timer);
  }, [iso, timezone]);

  return own ? <span className="text-muted"> {t("({time} your time)", { time: own })}</span> : null;
}

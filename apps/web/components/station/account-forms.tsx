"use client";

import { Button, Input } from "@auvyra/ui";
import { Bell, BellOff, CircleCheck, Eye, EyeOff, Heart, MailCheck, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ComponentProps, type ReactNode } from "react";
import {
  changeAccountPasswordAction,
  deleteAccountAction,
  forgotPasswordAction,
  resetPasswordAction,
  signInAction,
  signOutListenerAction,
  signUpAction,
  toggleFavoriteAction,
  toggleShowReminderAction,
  updateNameAction,
  verifyEmailAction,
} from "@/app/(station)/account/actions";
import { Field } from "@/components/dashboard/ui";
import type { FormResult } from "@/lib/forms";
import type { FavoriteType } from "@/lib/services/accounts";
import { useT } from "@/components/station/i18n";

function Outcome({ result }: { result: FormResult | null }) {
  if (!result?.message) return null;
  return (
    <p role={result.ok ? "status" : "alert"} className={result.ok ? "flex items-center gap-2 text-sm text-success" : "text-sm text-danger"}>
      {result.ok && <CircleCheck className="size-5 shrink-0" aria-hidden="true" />}
      {result.message}
    </p>
  );
}

function useForm(submit: () => Promise<FormResult>, onDone?: (result: FormResult) => void) {
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const outcome = await submit();
      setResult(outcome);
      if (outcome.ok) onDone?.(outcome);
    });
  };
  return { result, pending, errors, onSubmit };
}

const SHORTEST_PASSWORD = 12;

function PasswordInput(props: ComponentProps<typeof Input>) {
  const t = useT();
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <Input {...props} type={shown ? "text" : "password"} className="pr-11" />
      <button
        type="button"
        aria-pressed={shown}
        aria-label={shown ? t("Hide what you typed") : t("Show what you typed")}
        onClick={() => setShown((value) => !value)}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted transition-colors hover:text-foreground"
      >
        {shown ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
      </button>
    </span>
  );
}

function Form({ onSubmit, children }: { onSubmit: (event: React.FormEvent) => void; children: ReactNode }) {
  return (
    <form className="relative grid gap-4" onSubmit={onSubmit}>
      {children}
    </form>
  );
}

export function SignUpForm({ confirming }: { confirming: boolean }) {
  const t = useT();
  const router = useRouter();
  const [values, setValues] = useState({ name: "", email: "", password: "", website: "" });
  const form = useForm(
    () => signUpAction(values),
    (outcome) => {
      // With no email to confirm, they are already signed in.
      if (!outcome.message) {
        router.push("/account");
        router.refresh();
      }
    },
  );
  if (form.result?.ok && form.result.message) {
    return (
      <div role="status" className="grid justify-items-center gap-2 py-4 text-center">
        <span className="grid size-12 place-items-center rounded-full bg-primary/15 text-secondary">
          <MailCheck className="size-6" aria-hidden="true" />
        </span>
        <p className="mt-2 font-display text-xl font-semibold tracking-tight">{t("Almost there")}</p>
        <p>{form.result.message}</p>
        <p className="text-sm wrap-anywhere text-muted">{t("We sent it to {email}. It can take a minute, so check your spam folder too.", { email: values.email })}</p>
      </div>
    );
  }
  return (
    <Form onSubmit={form.onSubmit}>
      <Field label={t("Your name")} error={form.errors.name}>
        <Input required maxLength={60} autoComplete="name" value={values.name} onChange={(event) => setValues({ ...values, name: event.target.value })} />
      </Field>
      <Field label={t("Email")} hint={confirming ? t("We will send a link to confirm it.") : undefined} error={form.errors.email}>
        <Input required type="email" autoComplete="email" placeholder="you@example.com" value={values.email} onChange={(event) => setValues({ ...values, email: event.target.value })} />
      </Field>
      <Field label={t("Password")} hint={values.password.length >= SHORTEST_PASSWORD ? t("That is long enough.") : t("At least {shortest} characters. You have {count}.", { shortest: SHORTEST_PASSWORD, count: values.password.length })} error={form.errors.password}>
        <PasswordInput required autoComplete="new-password" minLength={SHORTEST_PASSWORD} maxLength={128} value={values.password} onChange={(event) => setValues({ ...values, password: event.target.value })} />
      </Field>
      {/* A trap for bots. People never see or reach it. */}
      <div aria-hidden="true" className="absolute -left-[9999px]">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" value={values.website} onChange={(event) => setValues({ ...values, website: event.target.value })} />
        </label>
      </div>
      <Outcome result={form.result} />
      <Button type="submit" disabled={form.pending} className="w-full">
        {form.pending ? t("Creating…") : t("Create account")}
      </Button>
      <p className="text-center text-xs text-muted">{t("We only use your email for this account.")}</p>
    </Form>
  );
}

export function SignInForm({ canReset }: { canReset: boolean }) {
  const t = useT();
  const router = useRouter();
  const [values, setValues] = useState({ email: "", password: "" });
  const form = useForm(
    () => signInAction(values),
    () => {
      router.push("/account");
      router.refresh();
    },
  );
  return (
    <Form onSubmit={form.onSubmit}>
      <Field label={t("Email")}>
        <Input required type="email" autoComplete="email" value={values.email} onChange={(event) => setValues({ ...values, email: event.target.value })} />
      </Field>
      <Field label={t("Password")}>
        <PasswordInput required autoComplete="current-password" value={values.password} onChange={(event) => setValues({ ...values, password: event.target.value })} />
      </Field>
      <Outcome result={form.result} />
      <Button type="submit" disabled={form.pending} className="w-full">
        {form.pending ? t("Signing in…") : t("Sign in")}
      </Button>
      {canReset && (
        <Link href="/account/forgot" className="justify-self-center text-sm text-muted hover:text-foreground">
          {t("Forgot your password?")}
        </Link>
      )}
    </Form>
  );
}

export function ForgotPasswordForm() {
  const t = useT();
  const [email, setEmail] = useState("");
  const form = useForm(() => forgotPasswordAction(email));
  if (form.result?.ok) return <Outcome result={form.result} />;
  return (
    <Form onSubmit={form.onSubmit}>
      <Field label={t("Email")}>
        <Input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
      </Field>
      <Outcome result={form.result} />
      <Button type="submit" disabled={form.pending} className="w-full">
        {form.pending ? t("Sending…") : t("Send reset link")}
      </Button>
    </Form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const t = useT();
  const [password, setPassword] = useState("");
  const form = useForm(() => resetPasswordAction(token, password));
  if (form.result?.ok) {
    return (
      <div className="grid gap-3">
        <Outcome result={form.result} />
        <Link href="/account/sign-in" className="text-sm text-secondary hover:underline">
          {t("Sign in")}
        </Link>
      </div>
    );
  }
  return (
    <Form onSubmit={form.onSubmit}>
      <Field label={t("New password")} hint={t("At least 12 characters.")} error={form.errors.password}>
        <PasswordInput required autoComplete="new-password" minLength={12} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} />
      </Field>
      <Outcome result={form.result} />
      <Button type="submit" disabled={form.pending} className="w-full">
        {form.pending ? t("Saving…") : t("Change password")}
      </Button>
    </Form>
  );
}

/** A button rather than opening the link alone, because mail scanners follow every link. */
export function VerifyEmailButton({ token }: { token: string }) {
  const t = useT();
  const form = useForm(() => verifyEmailAction(token));
  return (
    <Form onSubmit={form.onSubmit}>
      <Outcome result={form.result} />
      {form.result?.ok ? (
        <Link href="/account/sign-in" className="text-sm text-secondary hover:underline">
          {t("Sign in")}
        </Link>
      ) : (
        <Button type="submit" disabled={form.pending} className="w-full">
          {form.pending ? t("Confirming…") : t("Confirm my email")}
        </Button>
      )}
    </Form>
  );
}

export function ProfileForm({ name }: { name: string }) {
  const t = useT();
  const [value, setValue] = useState(name);
  const form = useForm(() => updateNameAction(value));
  return (
    <Form onSubmit={form.onSubmit}>
      <Field label={t("Your name")} hint={t("Filled in for you on shoutouts and comments.")} error={form.errors.name}>
        <Input required maxLength={60} value={value} onChange={(event) => setValue(event.target.value)} />
      </Field>
      <Outcome result={form.result} />
      <Button type="submit" variant="secondary" disabled={form.pending} className="w-fit">
        {form.pending ? t("Saving…") : t("Save name")}
      </Button>
    </Form>
  );
}

export function ChangePasswordForm() {
  const t = useT();
  const [values, setValues] = useState({ current: "", next: "" });
  const form = useForm(
    () => changeAccountPasswordAction(values),
    () => setValues({ current: "", next: "" }),
  );
  return (
    <Form onSubmit={form.onSubmit}>
      <Field label={t("Current password")} error={form.errors.current}>
        <PasswordInput required autoComplete="current-password" value={values.current} onChange={(event) => setValues({ ...values, current: event.target.value })} />
      </Field>
      <Field label={t("New password")} hint={t("At least 12 characters.")} error={form.errors.next}>
        <PasswordInput required autoComplete="new-password" minLength={12} maxLength={128} value={values.next} onChange={(event) => setValues({ ...values, next: event.target.value })} />
      </Field>
      <Outcome result={form.result} />
      <Button type="submit" variant="secondary" disabled={form.pending} className="w-fit">
        {form.pending ? t("Saving…") : t("Change password")}
      </Button>
    </Form>
  );
}

export function SignOutButton() {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="secondary"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await signOutListenerAction();
          router.push("/");
          router.refresh();
        })
      }
    >
      {t("Sign out")}
    </Button>
  );
}

export function DeleteAccountForm() {
  const t = useT();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const form = useForm(
    () => deleteAccountAction(password),
    () => {
      router.push("/");
      router.refresh();
    },
  );
  return (
    <Form onSubmit={form.onSubmit}>
      <Field label={t("Your password")} hint={t("This removes your account and saved favorites for good.")} error={form.errors.password}>
        <PasswordInput required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </Field>
      <Outcome result={form.result} />
      <Button type="submit" variant="destructive" disabled={form.pending} className="w-fit">
        {form.pending ? t("Deleting…") : t("Delete my account")}
      </Button>
    </Form>
  );
}

export function RemoveFavoriteButton({ type, id, title }: { type: FavoriteType; id: string; title: string }) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      aria-label={t("Remove {title}", { title })}
      disabled={pending}
      className="shrink-0 rounded-sm p-1 text-muted transition-colors hover:text-foreground"
      onClick={() =>
        startTransition(async () => {
          await toggleFavoriteAction(type, id);
          router.refresh();
        })
      }
    >
      <X className="size-4" aria-hidden="true" />
    </button>
  );
}

/** An email shortly before the show starts. Turning it on also saves the show. */
export function ReminderButton({ showId, initial, compact = false }: { showId: string; initial: boolean; compact?: boolean }) {
  const t = useT();
  const router = useRouter();
  const [remind, setRemind] = useState(initial);
  const [pending, startTransition] = useTransition();
  const Icon = remind ? Bell : BellOff;
  return (
    <Button
      type="button"
      variant={compact ? "ghost" : "secondary"}
      size={compact ? "sm" : "default"}
      disabled={pending}
      aria-pressed={remind}
      onClick={() =>
        startTransition(async () => {
          const result = await toggleShowReminderAction(showId);
          if (result) setRemind(result.remind);
          router.refresh();
        })
      }
    >
      <Icon aria-hidden="true" className={remind ? "text-primary" : undefined} /> {remind ? t("Reminders on") : t("Remind me by email")}
    </Button>
  );
}

/** Signed out, this becomes an invitation, so nobody presses a button that cannot work. */
export function FavoriteButton({ type, id, label, initial, signedIn }: { type: FavoriteType; id: string; label: string; initial: boolean; signedIn: boolean }) {
  const t = useT();
  const [saved, setSaved] = useState(initial);
  const [pending, startTransition] = useTransition();
  if (!signedIn) {
    return (
      <Button asChild variant="secondary">
        <Link href="/account/sign-in">
          <Heart aria-hidden="true" /> {t("Sign in to save")}
        </Link>
      </Button>
    );
  }
  return (
    <Button
      type="button"
      variant="secondary"
      disabled={pending}
      aria-pressed={saved}
      onClick={() =>
        startTransition(async () => {
          const result = await toggleFavoriteAction(type, id);
          if (result) setSaved(result.saved);
        })
      }
    >
      <Heart aria-hidden="true" className={saved ? "fill-primary text-primary" : undefined} /> {saved ? t("Saved") : t("Save {thing}", { thing: t(label) })}
    </Button>
  );
}

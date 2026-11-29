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
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <Input {...props} type={shown ? "text" : "password"} className="pr-11" />
      <button
        type="button"
        aria-pressed={shown}
        aria-label={shown ? "Hide what you typed" : "Show what you typed"}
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
        <p className="mt-2 font-display text-xl font-semibold tracking-tight">Almost there</p>
        <p>{form.result.message}</p>
        <p className="text-sm wrap-anywhere text-muted">We sent it to {values.email}. It can take a minute, so check your spam folder too.</p>
      </div>
    );
  }
  return (
    <Form onSubmit={form.onSubmit}>
      <Field label="Your name" error={form.errors.name}>
        <Input required maxLength={60} autoComplete="name" value={values.name} onChange={(event) => setValues({ ...values, name: event.target.value })} />
      </Field>
      <Field label="Email" hint={confirming ? "We will send a link to confirm it." : undefined} error={form.errors.email}>
        <Input required type="email" autoComplete="email" placeholder="you@example.com" value={values.email} onChange={(event) => setValues({ ...values, email: event.target.value })} />
      </Field>
      <Field label="Password" hint={values.password.length >= SHORTEST_PASSWORD ? "That is long enough." : `At least ${SHORTEST_PASSWORD} characters. You have ${values.password.length}.`} error={form.errors.password}>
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
        {form.pending ? "Creating…" : "Create account"}
      </Button>
      <p className="text-center text-xs text-muted">We only use your email for this account.</p>
    </Form>
  );
}

export function SignInForm({ canReset }: { canReset: boolean }) {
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
      <Field label="Email">
        <Input required type="email" autoComplete="email" value={values.email} onChange={(event) => setValues({ ...values, email: event.target.value })} />
      </Field>
      <Field label="Password">
        <PasswordInput required autoComplete="current-password" value={values.password} onChange={(event) => setValues({ ...values, password: event.target.value })} />
      </Field>
      <Outcome result={form.result} />
      <Button type="submit" disabled={form.pending} className="w-full">
        {form.pending ? "Signing in…" : "Sign in"}
      </Button>
      {canReset && (
        <Link href="/account/forgot" className="justify-self-center text-sm text-muted hover:text-foreground">
          Forgot your password?
        </Link>
      )}
    </Form>
  );
}

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const form = useForm(() => forgotPasswordAction(email));
  if (form.result?.ok) return <Outcome result={form.result} />;
  return (
    <Form onSubmit={form.onSubmit}>
      <Field label="Email">
        <Input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
      </Field>
      <Outcome result={form.result} />
      <Button type="submit" disabled={form.pending} className="w-full">
        {form.pending ? "Sending…" : "Send reset link"}
      </Button>
    </Form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const form = useForm(() => resetPasswordAction(token, password));
  if (form.result?.ok) {
    return (
      <div className="grid gap-3">
        <Outcome result={form.result} />
        <Link href="/account/sign-in" className="text-sm text-secondary hover:underline">
          Sign in
        </Link>
      </div>
    );
  }
  return (
    <Form onSubmit={form.onSubmit}>
      <Field label="New password" hint="At least 12 characters." error={form.errors.password}>
        <PasswordInput required autoComplete="new-password" minLength={12} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} />
      </Field>
      <Outcome result={form.result} />
      <Button type="submit" disabled={form.pending} className="w-full">
        {form.pending ? "Saving…" : "Change password"}
      </Button>
    </Form>
  );
}

/** A button rather than opening the link alone, because mail scanners follow every link. */
export function VerifyEmailButton({ token }: { token: string }) {
  const form = useForm(() => verifyEmailAction(token));
  return (
    <Form onSubmit={form.onSubmit}>
      <Outcome result={form.result} />
      {form.result?.ok ? (
        <Link href="/account/sign-in" className="text-sm text-secondary hover:underline">
          Sign in
        </Link>
      ) : (
        <Button type="submit" disabled={form.pending} className="w-full">
          {form.pending ? "Confirming…" : "Confirm my email"}
        </Button>
      )}
    </Form>
  );
}

export function ProfileForm({ name }: { name: string }) {
  const [value, setValue] = useState(name);
  const form = useForm(() => updateNameAction(value));
  return (
    <Form onSubmit={form.onSubmit}>
      <Field label="Your name" hint="Filled in for you on shoutouts and comments." error={form.errors.name}>
        <Input required maxLength={60} value={value} onChange={(event) => setValue(event.target.value)} />
      </Field>
      <Outcome result={form.result} />
      <Button type="submit" variant="secondary" disabled={form.pending} className="w-fit">
        {form.pending ? "Saving…" : "Save name"}
      </Button>
    </Form>
  );
}

export function ChangePasswordForm() {
  const [values, setValues] = useState({ current: "", next: "" });
  const form = useForm(
    () => changeAccountPasswordAction(values),
    () => setValues({ current: "", next: "" }),
  );
  return (
    <Form onSubmit={form.onSubmit}>
      <Field label="Current password" error={form.errors.current}>
        <PasswordInput required autoComplete="current-password" value={values.current} onChange={(event) => setValues({ ...values, current: event.target.value })} />
      </Field>
      <Field label="New password" hint="At least 12 characters." error={form.errors.next}>
        <PasswordInput required autoComplete="new-password" minLength={12} maxLength={128} value={values.next} onChange={(event) => setValues({ ...values, next: event.target.value })} />
      </Field>
      <Outcome result={form.result} />
      <Button type="submit" variant="secondary" disabled={form.pending} className="w-fit">
        {form.pending ? "Saving…" : "Change password"}
      </Button>
    </Form>
  );
}

export function SignOutButton() {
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
      Sign out
    </Button>
  );
}

export function DeleteAccountForm() {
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
      <Field label="Your password" hint="This removes your account and saved favorites for good." error={form.errors.password}>
        <PasswordInput required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </Field>
      <Outcome result={form.result} />
      <Button type="submit" variant="destructive" disabled={form.pending} className="w-fit">
        {form.pending ? "Deleting…" : "Delete my account"}
      </Button>
    </Form>
  );
}

export function RemoveFavoriteButton({ type, id, title }: { type: FavoriteType; id: string; title: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      aria-label={`Remove ${title}`}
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
      <Icon aria-hidden="true" className={remind ? "text-primary" : undefined} /> {remind ? "Reminders on" : "Remind me by email"}
    </Button>
  );
}

/** Signed out, this becomes an invitation, so nobody presses a button that cannot work. */
export function FavoriteButton({ type, id, label, initial, signedIn }: { type: FavoriteType; id: string; label: string; initial: boolean; signedIn: boolean }) {
  const [saved, setSaved] = useState(initial);
  const [pending, startTransition] = useTransition();
  if (!signedIn) {
    return (
      <Button asChild variant="secondary">
        <Link href="/account/sign-in">
          <Heart aria-hidden="true" /> Sign in to save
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
      <Heart aria-hidden="true" className={saved ? "fill-primary text-primary" : undefined} /> {saved ? `Saved` : `Save ${label}`}
    </Button>
  );
}

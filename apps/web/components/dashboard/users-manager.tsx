"use client";

import { Badge, Button, Card, CardContent, Input, Select } from "@auvyra/ui";
import { UserPlus } from "lucide-react";
import { useState, useTransition } from "react";
import { createUserAction, deleteUserAction, resetUserPasswordAction, setUserEnabledAction, setUserRoleAction } from "@/app/dashboard/admin-actions";
import { resetUserTwoFactorAction } from "@/app/dashboard/security-actions";
import type { FormResult } from "@/lib/forms";
import { DeleteButton } from "./form-parts";
import { Field } from "./ui";

export interface ManagedUser {
  id: string;
  name: string;
  email: string;
  role: string;
  status: "active" | "disabled";
  lastLogin: string;
  manageable: boolean;
  isYou: boolean;
  twoFactor: boolean;
}

function TemporaryPassword({ name, password }: { name: string; password: string }) {
  return (
    <div role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm">
      <p className="font-medium">Temporary password for {name}</p>
      <code className="mt-1 block font-mono text-base break-all select-all" data-testid="temporary-password">
        {password}
      </code>
      <p className="mt-1 text-muted">Copy it now and send it to them securely. It will not be shown again.</p>
    </div>
  );
}

export function UsersManager({ users, roles }: { users: ManagedUser[]; roles: string[] }) {
  const [form, setForm] = useState({ name: "", email: "", role: roles.at(-1) ?? "viewer" });
  const [result, setResult] = useState<FormResult | null>(null);
  const [issued, setIssued] = useState<{ name: string; password: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};

  const run = (work: () => Promise<FormResult>) =>
    startTransition(async () => {
      const outcome = await work();
      setNotice(outcome.ok ? null : (outcome.message ?? "That did not work."));
    });

  return (
    <div className="grid gap-4">
      {issued && <TemporaryPassword name={issued.name} password={issued.password} />}
      {notice && (
        <p role="alert" className="text-sm text-danger">
          {notice}
        </p>
      )}

      <Card>
        <CardContent>
          <form
            className="grid items-start gap-3 sm:grid-cols-[1fr_1fr_10rem_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              startTransition(async () => {
                const outcome = await createUserAction(form);
                setResult(outcome);
                if (outcome.ok && outcome.temporaryPassword) {
                  setIssued({ name: form.name, password: outcome.temporaryPassword });
                  setForm({ name: "", email: "", role: form.role });
                }
              });
            }}
          >
            <Field label="Name" error={errors.name}>
              <Input required maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </Field>
            <Field label="Email" error={errors.email}>
              <Input required type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
            </Field>
            <Field label="Role">
              <Select aria-label="New user role" value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
                {roles.map((role) => (
                  <option key={role} value={role} className="capitalize">
                    {role}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" disabled={pending} className="sm:mt-[1.625rem]">
              <UserPlus aria-hidden="true" /> Add user
            </Button>
          </form>
          {result && !result.ok && !result.fields && <p className="mt-2 text-sm text-danger">{result.message}</p>}
        </CardContent>
      </Card>

      <ul className="grid grid-cols-1 gap-3">
        {users.map((user) => (
          <li key={user.id}>
            <Card className="p-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="truncate text-sm font-medium">
                    {user.name} {user.isYou && <span className="text-muted">(you)</span>}
                  </p>
                  <p className="truncate text-xs text-muted">
                    {user.email} · Last sign-in: {user.lastLogin}
                  </p>
                </div>
                {user.status === "disabled" && <Badge variant="danger">Disabled</Badge>}
                {user.twoFactor ? <Badge variant="success">Two-factor</Badge> : <Badge>No two-factor</Badge>}
                {user.manageable ? (
                  <Select
                    aria-label={`Role for ${user.name}`}
                    className="h-8 w-36 capitalize"
                    value={user.role}
                    disabled={pending}
                    onChange={(event) => run(() => setUserRoleAction(user.id, event.target.value))}
                  >
                    {roles.map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Badge className="capitalize">{user.role}</Badge>
                )}
              </div>
              {user.manageable && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() =>
                      startTransition(async () => {
                        const outcome = await resetUserPasswordAction(user.id);
                        if (outcome.ok && outcome.temporaryPassword) setIssued({ name: user.name, password: outcome.temporaryPassword });
                        else setNotice(outcome.message ?? "That did not work.");
                      })
                    }
                  >
                    Reset password
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => run(() => setUserEnabledAction(user.id, user.status === "disabled"))}
                  >
                    {user.status === "disabled" ? "Enable" : "Disable"}
                  </Button>
                  {user.twoFactor && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      onClick={() => {
                        // A lost phone is the usual reason, so this asks once before doing it.
                        if (window.confirm(`Turn off two-factor sign-in for ${user.name}? They can sign in with just their password until they set it up again.`)) {
                          run(() => resetUserTwoFactorAction(user.id));
                        }
                      }}
                    >
                      Reset two-factor
                    </Button>
                  )}
                  <DeleteButton label="Delete" onDelete={() => deleteUserAction(user.id)} />
                </div>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

import type { Metadata } from "next";
import { AccountForm } from "@/components/dashboard/account-form";
import { DevicesCard } from "@/components/dashboard/devices-card";
import { NotificationPreferences } from "@/components/dashboard/notification-preferences";
import { TwoFactorCard } from "@/components/dashboard/two-factor-card";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getCurrentSessionId } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { isEmailReady } from "@/lib/services/email";
import { loadEmailPreferences, NOTIFICATION_KINDS, type NotificationKind } from "@/lib/services/notifications";
import { listOwnSessions } from "@/lib/services/security";
import { loadSecurityPolicy, twoFactorStatus } from "@/lib/services/two-factor";

export const metadata: Metadata = { title: "Your account" };

export default async function AccountPage() {
  const { user, station } = await getDashboardContext();
  const db = await getDb();
  const [preferences, emailReady, twoFactor, policy, sessions] = await Promise.all([
    loadEmailPreferences(db, user.id),
    isEmailReady(db, station.id),
    twoFactorStatus(db, user.id),
    loadSecurityPolicy(db),
    getCurrentSessionId().then((current) => listOwnSessions(db, user.id, current)),
  ]);
  const options = (Object.keys(NOTIFICATION_KINDS) as NotificationKind[]).filter((kind) => can(user.role, NOTIFICATION_KINDS[kind].permission)).map((kind) => ({ kind, label: NOTIFICATION_KINDS[kind].label }));

  return (
    <>
      <PageHeader title="Your account" description={`Signed in as ${user.email}.`} />
      <AccountForm />
      <TwoFactorCard enabled={twoFactor.enabled} since={twoFactor.enabledAt} recoveryLeft={twoFactor.recoveryLeft} required={policy.requireTwoFactor} station={station.name} />
      <DevicesCard sessions={sessions} />
      {options.length > 0 && <NotificationPreferences options={options} initial={preferences} emailReady={emailReady} />}
    </>
  );
}

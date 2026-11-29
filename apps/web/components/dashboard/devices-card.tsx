import { Badge, Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import { Laptop, Smartphone } from "lucide-react";
import { signOutDeviceAction, signOutOtherDevicesAction } from "@/app/dashboard/security-actions";
import { formatRelative } from "@/lib/format";
import type { DeviceSession } from "@/lib/services/security";
import { ActionButton } from "./action-button";

const isPhone = (device: string) => /iPhone|Android|iPad/.test(device);

/** Every place this account is signed in. Any of them can be signed out from here. */
export function DevicesCard({ sessions }: { sessions: DeviceSession[] }) {
  const others = sessions.filter((session) => !session.current).length;
  return (
    <Card className="mt-4 max-w-md">
      <CardHeader>
        <CardTitle>Where you are signed in</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        <ul aria-label="Signed-in devices" className="grid gap-2">
          {sessions.map((session) => {
            const Icon = isPhone(session.device) ? Smartphone : Laptop;
            return (
              <li key={session.id} className="flex flex-wrap items-center gap-3 rounded-md border border-border p-3">
                <Icon className="size-5 shrink-0 text-muted" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {session.device}
                    {session.current && <Badge variant="primary">This device</Badge>}
                  </p>
                  <p className="text-xs text-muted">
                    Signed in {formatRelative(session.signedInAt)} · last used {formatRelative(session.lastActiveAt)}
                  </p>
                </div>
                {!session.current && (
                  <ActionButton action={signOutDeviceAction.bind(null, session.id)} variant="ghost">
                    Sign out
                  </ActionButton>
                )}
              </li>
            );
          })}
        </ul>
        {others > 0 && (
          <div>
            <ActionButton action={signOutOtherDevicesAction} confirm="Sign out every other device?">
              Sign out all other devices
            </ActionButton>
          </div>
        )}
        <p className="text-xs text-muted">Changing your password also signs out every other device.</p>
      </CardContent>
    </Card>
  );
}

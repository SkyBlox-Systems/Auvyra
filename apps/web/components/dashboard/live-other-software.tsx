"use client";

import { Button, Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import { Check, Copy, Eye, EyeOff } from "lucide-react";
import { useState, useTransition } from "react";

interface Connection {
  host: string;
  port: number;
  mount: string;
  username: string;
  password: string;
}

function Row({ label, value, secret = false }: { label: string; value: string; secret?: boolean }) {
  const [shown, setShown] = useState(!secret);
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border py-2 last:border-0">
      <dt className="w-28 shrink-0 text-xs text-muted">{label}</dt>
      <dd className="min-w-0 flex-1 font-mono text-sm break-all">{shown ? value : "•".repeat(16)}</dd>
      {secret && (
        <Button type="button" variant="ghost" size="sm" onClick={() => setShown(!shown)} aria-label={shown ? `Hide ${label}` : `Show ${label}`}>
          {shown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={`Copy ${label}`}
        onClick={() => {
          void navigator.clipboard.writeText(value).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </Button>
    </div>
  );
}

/** For presenters who would rather use BUTT, Mixxx or another program: their own DJ account's details. */
export function LiveOtherSoftware() {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  const ask = (reset: boolean) =>
    startTransition(async () => {
      setMessage("");
      try {
        const response = await fetch("/api/dashboard/live", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(reset ? { reset: true } : {}) });
        const body = (await response.json().catch(() => null)) as { connection?: Connection; message?: string } | null;
        if (!response.ok || !body?.connection) return setMessage(body?.message || "Your connection details could not be fetched.");
        setConnection(body.connection);
        if (reset) setMessage("New password made. Update it in your program before you next go live.");
      } catch {
        setMessage("Your connection details could not be fetched.");
      }
    });

  return (
    <Card className="mt-4 max-w-2xl">
      <CardHeader>
        <CardTitle>Use another program</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <p>You do not have to use Auvyra Live. BUTT, Mixxx, Rocket Broadcaster, SAM Broadcaster, PlayIt Live and most other broadcasting programs can go live on this station with the details below. They are yours alone.</p>
        {connection ? (
          <>
            <dl aria-label="Your connection details">
              <Row label="Server" value={connection.host} />
              <Row label="Port" value={String(connection.port)} />
              <Row label="Mount" value={connection.mount} />
              <Row label="Username" value={connection.username} />
              {/* Keyed, so a new password starts hidden again. */}
              <Row key={connection.password} label="Password" value={connection.password} secret />
            </dl>
            <details className="text-sm">
              <summary className="cursor-pointer text-secondary">How to enter these</summary>
              <ul className="mt-2 grid list-disc gap-1.5 pl-5 text-muted">
                <li>
                  <span className="text-foreground">BUTT:</span> Settings, Main, add a server. Type: Icecast. Address, Port, Icecast mountpoint, Icecast user and Password as above.
                </li>
                <li>
                  <span className="text-foreground">Mixxx:</span> Preferences, Live Broadcasting. Type: Icecast 2. Host, Port, Mount, Login and Password as above.
                </li>
                <li>
                  <span className="text-foreground">Anything else:</span> choose Icecast or Icecast 2, and MP3 or Ogg Vorbis at 128 kbps or more. If a program has no box for a username, enter the password as <span className="font-mono">username:password</span>.
                </li>
              </ul>
            </details>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => ask(true)}>
                {pending ? "Working…" : "Make a new password"}
              </Button>
              <p className="text-xs text-muted">Do this if someone else may have seen it. The Auvyra Live app picks the new one up by itself.</p>
            </div>
          </>
        ) : (
          <div>
            <Button type="button" variant="secondary" disabled={pending} onClick={() => ask(false)}>
              {pending ? "Fetching…" : "Show my connection details"}
            </Button>
          </div>
        )}
        {message && (
          <p role="status" className="text-sm text-muted">
            {message}
          </p>
        )}
        <p className="text-xs text-muted">Keep the password to yourself: anyone who has it can broadcast as you. Only one presenter can be live at a time.</p>
      </CardContent>
    </Card>
  );
}

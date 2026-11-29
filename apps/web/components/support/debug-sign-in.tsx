"use client";

import { Button, Card, CardContent, Input, Label } from "@auvyra/ui";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { leaveDebugAction, openDebugAction } from "@/app/support-debug/actions";

/**
 * The link from a support report carries the code after #, which browsers never send to a server, so
 * it stays out of logs. It's read here, taken out of the address bar, and checked by a server action.
 */
export function DebugSignIn() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const tried = useRef(false);

  const open = (value: string, fromLink = false) =>
    startTransition(async () => {
      const result = await openDebugAction(value);
      if (result.ok && fromLink) {
        // A fresh load of the plain address, so the code doesn't stay in the address bar or the history.
        // Next's router writes its first address back on an in-place refresh.
        window.location.replace(window.location.pathname);
        return;
      }
      if (fromLink) history.replaceState(history.state, "", window.location.pathname);
      if (result.ok) router.refresh();
      else setMessage(result.message ?? "That didn't work.");
    });

  useEffect(() => {
    const fromAddress = () => {
      const fromLink = decodeURIComponent(window.location.hash.slice(1));
      if (!fromLink) return;
      setMessage(null);
      open(fromLink, true);
    };
    // On arrival, and again if a link is opened in the same tab, which only changes the part after #.
    if (!tried.current) {
      tried.current = true;
      fromAddress();
    }
    window.addEventListener("hashchange", fromAddress);
    return () => window.removeEventListener("hashchange", fromAddress);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Card>
      <CardContent>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            open(code);
          }}
        >
          <Label htmlFor="debug-code">Access code</Label>
          <Input id="debug-code" autoComplete="off" spellCheck={false} placeholder="AUV-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" value={code} onChange={(event) => setCode(event.target.value)} />
          <Button type="submit" disabled={pending}>
            {pending ? "Checking…" : "Open the debug page"}
          </Button>
          {message && (
            <p role="status" className="text-sm text-danger">
              {message}
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

export function LeaveDebugButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await leaveDebugAction();
          router.refresh();
        })
      }
    >
      Close the debug page
    </Button>
  );
}

"use client";

import { Button, Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import { useState, useTransition } from "react";
import { setKofiShownAction } from "@/app/dashboard/kofi-actions";

/** System Settings: the Support Auvyra link in the menu, on or off. */
export function KofiCard({ shown, page }: { shown: boolean; page: string }) {
  const [on, setOn] = useState(shown);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle>Support Auvyra</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <p className="text-muted">
          Auvyra is free. A link at the bottom of the menu goes to{" "}
          <a href={page} target="_blank" rel="noopener noreferrer" className="text-secondary underline underline-offset-2">
            SkyBlox Systems&apos; Ko-fi page
          </a>
          , for anyone who&apos;d like to support it. It&apos;s only a link: nothing from Ko-fi loads in your dashboard. Your listeners never see it.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await setKofiShownAction(!on);
                if (result.ok) setOn(!on);
                setMessage(result.message ?? null);
              })
            }
          >
            {on ? "Hide the link" : "Show the link"}
          </Button>
          {message && (
            <p role="status" className="text-muted">
              {message}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

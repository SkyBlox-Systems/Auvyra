"use client";

import { Button, Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import { Download, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { ImportResult, ImportSummary } from "@/lib/services/transfer";

const TABLE_LABELS: Record<string, string> = {
  news: "News posts",
  articles: "Articles",
  pages: "Pages",
  presenters: "Presenters",
  shows: "Shows",
  applications: "Applications",
  contactSubmissions: "Contact messages",
  records: "Polls, events, listeners and more",
  trackPlays: "Songs in the log",
  trackLikes: "Likes",
  listenerSamples: "Listener readings",
  mediaAssets: "Images",
};

function Summary({ summary, added }: { summary: ImportSummary; added?: ImportResult["added"] }) {
  return (
    <ul className="grid gap-1 text-sm sm:grid-cols-2">
      {Object.entries(summary.counts).map(([table, count]) => (
        <li key={table} className="flex justify-between gap-3 rounded-sm bg-elevated px-2 py-1">
          <span className="text-muted">{TABLE_LABELS[table] ?? table}</span>
          <span className="tabular-nums">{added ? `${added[table as keyof typeof added] ?? 0} of ${count} added` : count}</span>
        </li>
      ))}
    </ul>
  );
}

export function StationTransfer() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [applyDesign, setApplyDesign] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const send = async <Reply,>(query: string): Promise<Reply | null> => {
    const response = await fetch(`/api/system/import?${query}`, { method: "POST", body: file ?? "" });
    const reply = (await response.json().catch(() => ({ error: "The import did not finish. Try again." }))) as Reply & { error?: string };
    if (!response.ok) {
      setError(reply.error ?? "The import did not finish. Try again.");
      return null;
    }
    return reply;
  };

  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle>Move your station</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-2">
          <p className="text-sm text-muted">Download your station as one file, then import it on another server or database engine. Team accounts, sign-ins, API keys and email passwords are never included.</p>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary">
              <a href="/api/system/export" download>
                <Download aria-hidden="true" /> Export website
              </a>
            </Button>
            <Button asChild variant="secondary">
              <a href="/api/system/export?scope=everything" download>
                <Download aria-hidden="true" /> Export everything
              </a>
            </Button>
          </div>
          <p className="text-xs text-muted">Website holds your content, design, images, polls, competitions and events. Everything adds listener accounts, subscribers, messages, applications and your song history, so treat that file as private.</p>
        </div>

        <div className="grid gap-3 border-t border-border pt-4">
          <p className="text-sm text-muted">Import adds to this station and skips anything already here, so running it twice changes nothing.</p>
          <input
            ref={input}
            type="file"
            accept="application/json,.json"
            aria-label="Choose an export file"
            className="sr-only"
            data-testid="import-input"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setSummary(null);
              setResult(null);
              setError(null);
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" onClick={() => input.current?.click()}>
              <Upload aria-hidden="true" /> Choose a file
            </Button>
            {file && <span className="min-w-0 truncate text-sm text-muted">{file.name}</span>}
            {file && !summary && (
              <Button
                type="button"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    setError(null);
                    setSummary(await send<ImportSummary>("preview=1"));
                  })
                }
              >
                {pending ? "Checking…" : "Check this file"}
              </Button>
            )}
          </div>
          {summary && !result && (
            <div className="grid gap-3">
              <p className="text-sm">
                From <strong>{summary.stationName}</strong>, exported {new Date(summary.exportedAt).toLocaleDateString()}.
              </p>
              <Summary summary={summary} />
              {summary.images > 0 && <p className="text-sm text-muted">Includes {summary.images} image files.</p>}
              {summary.imagesLeftOut > 0 && <p className="text-sm text-warning">{summary.imagesLeftOut} images were too big to fit in this file. Copy them across from your old uploads folder.</p>}
              {summary.invalid > 0 && <p className="text-sm text-warning">{summary.invalid} rows could not be read and will be left out.</p>}
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-primary" checked={applyDesign} onChange={(event) => setApplyDesign(event.target.checked)} />
                Also replace this station&apos;s name, design and settings
              </label>
              <Button
                type="button"
                className="w-fit"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    setError(null);
                    const outcome = await send<ImportResult>(`design=${applyDesign ? 1 : 0}`);
                    setResult(outcome);
                    if (outcome) router.refresh();
                  })
                }
              >
                {pending ? "Importing…" : "Import"}
              </Button>
            </div>
          )}
          {result && (
            <div className="grid gap-3">
              <p role="status" className="text-sm text-success">
                Import finished.
              </p>
              <Summary summary={result} added={result.added} />
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

"use client";

import { Button, Card, CardContent, CardHeader, CardTitle, cn, Input, Select } from "@auvyra/ui";
import { useRef, useState, useTransition } from "react";
import { previewImportAction, runImportAction } from "@/app/dashboard/import-actions";
import type { ImportPreview, ImportResult } from "@/lib/import/apply";
import type { ImportKind } from "@/lib/import/types";
import { Field } from "./ui";

type Source = "wordpress-site" | "wordpress-file" | "libretime" | "csv";

const SOURCES: { value: Source; title: string; description: string }[] = [
  { value: "wordpress-site", title: "A WordPress site", description: "Posts become news, and pages come across too. With the Radio Station plugin, its shows, hosts and schedule as well." },
  { value: "wordpress-file", title: "A WordPress export file", description: "For a site that's offline or has its API switched off. In WordPress: Tools, Export, All content." },
  { value: "libretime", title: "LibreTime or Airtime", description: "Your shows and their weekly times, from LibreTime's public schedule." },
  { value: "csv", title: "A spreadsheet", description: "Presenters, shows, news, pages or newsletter subscribers, from any old dashboard. Save the sheet as CSV." },
];

const KIND_LABELS: Record<ImportKind, [one: string, many: string]> = {
  presenters: ["presenter", "presenters"],
  shows: ["show", "shows"],
  news: ["news story", "news stories"],
  pages: ["page", "pages"],
  subscribers: ["newsletter subscriber", "newsletter subscribers"],
};
const counted = (count: number, kind: ImportKind) => `${count} ${KIND_LABELS[kind][count === 1 ? 0 : 1]}`;

const WHERE: Record<ImportKind, { href: string; label: string }> = {
  presenters: { href: "/dashboard/presenters", label: "Presenters" },
  shows: { href: "/dashboard/schedule", label: "Schedule" },
  news: { href: "/dashboard/news", label: "News" },
  pages: { href: "/dashboard/pages", label: "Pages" },
  subscribers: { href: "/dashboard/subscribers", label: "Subscribers" },
};

export function ImportForm() {
  const [source, setSource] = useState<Source>("wordpress-site");
  const [address, setAddress] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [csvKind, setCsvKind] = useState<ImportKind | "auto">("auto");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [kinds, setKinds] = useState<ImportKind[]>([]);
  const [copyImages, setCopyImages] = useState(true);
  const [consent, setConsent] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);
  const byAddress = source === "wordpress-site" || source === "libretime";

  const formData = () => {
    const form = new FormData();
    form.set("source", source);
    form.set("address", address);
    form.set("csvKind", csvKind);
    if (!byAddress && file) form.set("file", file);
    return form;
  };
  const reset = () => {
    setPreview(null);
    setResult(null);
    setProblem(null);
  };

  const check = () =>
    startTransition(async () => {
      reset();
      const outcome = await previewImportAction(formData());
      if (!outcome.ok) return setProblem(outcome.message);
      setPreview(outcome.value);
      // Everything new is ticked, apart from subscribers, which need the station to confirm consent.
      setKinds(outcome.value.kinds.filter((entry) => entry.kind !== "subscribers" && entry.found > entry.existing).map((entry) => entry.kind));
      setConsent(false);
    });

  const run = () =>
    startTransition(async () => {
      setProblem(null);
      const form = formData();
      for (const kind of kinds) form.append("kinds", kind);
      if (copyImages) form.set("copyImages", "on");
      if (consent) form.set("consent", "on");
      const outcome = await runImportAction(form);
      if (!outcome.ok) return setProblem(outcome.message);
      setResult(outcome.value);
      setPreview(null);
    });

  return (
    <div className="grid max-w-3xl gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Where from</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="sr-only">Where you&apos;re importing from</legend>
            {SOURCES.map((option) => (
              <label
                key={option.value}
                className={cn("flex cursor-pointer gap-3 rounded-lg border p-3 text-sm transition-colors", source === option.value ? "border-primary bg-primary/10" : "border-border hover:border-border-strong")}
              >
                <input
                  type="radio"
                  name="source"
                  value={option.value}
                  checked={source === option.value}
                  onChange={() => {
                    setSource(option.value);
                    setFile(null);
                    if (fileInput.current) fileInput.current.value = "";
                    reset();
                  }}
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                />
                <span>
                  <span className="block font-medium">{option.title}</span>
                  <span className="block text-muted">{option.description}</span>
                </span>
              </label>
            ))}
          </fieldset>

          {byAddress ? (
            <Field label={source === "libretime" ? "LibreTime's address" : "The site's address"} hint={source === "libretime" ? "Where LibreTime itself is, such as libretime.example.com." : "Such as radio.example.com."}>
              <Input type="text" inputMode="url" autoComplete="off" spellCheck={false} placeholder="radio.example.com" value={address}
                onChange={(event) => {
                  setAddress(event.target.value);
                  reset();
                }}
              />
            </Field>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={source === "csv" ? "Spreadsheet (CSV)" : "Export file (XML)"} hint="Up to 10 MB.">
                <input
                  ref={fileInput}
                  type="file"
                  accept={source === "csv" ? ".csv,text/csv,text/plain" : ".xml,application/xml,text/xml"}
                  className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-elevated file:px-3 file:py-2 file:text-sm file:text-foreground"
                  onChange={(event) => {
                    setFile(event.target.files?.[0] ?? null);
                    reset();
                  }}
                />
              </Field>
              {source === "csv" && (
                <Field label="What's in it" hint="Auvyra can usually tell from the headings.">
                  <Select
                    value={csvKind}
                    onChange={(event) => {
                      setCsvKind(event.target.value as ImportKind | "auto");
                      reset();
                    }}
                  >
                    <option value="auto">Work it out from the headings</option>
                    <option value="presenters">Presenters</option>
                    <option value="shows">Shows</option>
                    <option value="news">News stories</option>
                    <option value="pages">Pages</option>
                    <option value="subscribers">Newsletter subscribers</option>
                  </Select>
                </Field>
              )}
            </div>
          )}

          {source === "csv" && (
            <details className="rounded-lg border border-border p-3 text-sm text-muted">
              <summary className="cursor-pointer font-medium text-foreground">Which columns to use</summary>
              <ul className="mt-2 grid list-disc gap-1 pl-5">
                <li>Presenters: Name, Bio, Photo (a web address), DJ names.</li>
                <li>Shows: Show, Days (such as &ldquo;Mon-Fri&rdquo; or &ldquo;Saturday&rdquo;), Start, End or Length (minutes), Presenters, Description, Image. One row per show, or one per time slot.</li>
                <li>News or pages: Title, Body (text or HTML), Date, Image, Category.</li>
                <li>Subscribers: Email, and the date they signed up if you have it.</li>
              </ul>
              <p className="mt-2">Moving from Radio.co, RadioKing or Centova Cast? They don&apos;t share schedules or presenters through an API, so copy them into a sheet like this.</p>
            </details>
          )}

          <div>
            <Button type="button" onClick={check} disabled={pending || (byAddress ? !address.trim() : !file)}>
              {pending && !preview ? "Reading…" : "Check what's there"}
            </Button>
            <p className="mt-2 text-xs text-muted">Nothing is saved until you choose what to import.</p>
          </div>
        </CardContent>
      </Card>

      {problem && (
        <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 p-4 text-sm">
          {problem}
        </p>
      )}

      {preview && (
        <Card>
          <CardHeader>
            <CardTitle>Found in {preview.source}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm">
            {preview.kinds.length === 0 ? (
              <p className="text-muted">Nothing that can be imported was found.</p>
            ) : (
              <fieldset className="grid gap-3">
                <legend className="mb-1 font-medium">Choose what to import</legend>
                {preview.kinds.map((entry) => {
                  const fresh = entry.found - entry.existing;
                  return (
                    <label key={entry.kind} className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 shrink-0 accent-primary"
                        checked={kinds.includes(entry.kind)}
                        disabled={fresh === 0}
                        onChange={(event) => setKinds((current) => (event.target.checked ? [...current, entry.kind] : current.filter((kind) => kind !== entry.kind)))}
                      />
                      <span>
                        <span className="block font-medium">
                          {counted(entry.found, entry.kind)}
                          {entry.existing > 0 && <span className="font-normal text-muted"> ({entry.existing} already here, so skipped)</span>}
                        </span>
                        {entry.examples.length > 0 && <span className="block text-muted">{entry.examples.join(", ")}{entry.found > entry.examples.length ? "…" : ""}</span>}
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            )}

            {kinds.includes("subscribers") && (
              <label className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3">
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
                <span>
                  <span className="block font-medium">These people agreed to get our emails</span>
                  <span className="block text-muted">
                    Only import people who signed up to your newsletter themselves. They&apos;re added as subscribed, and every email you send them has an
                    unsubscribe link.
                  </span>
                </span>
              </label>
            )}

            {preview.images > 0 && (
              <label className="flex items-start gap-3">
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={copyImages} onChange={(event) => setCopyImages(event.target.checked)} />
                <span>
                  <span className="block font-medium">Copy {preview.images === 1 ? "the picture" : `the ${preview.images} pictures`} to this server</span>
                  <span className="block text-muted">So they keep working after the old site is gone. Copies go in your Media Library. Left unticked, they load from the old site.</span>
                </span>
              </label>
            )}

            {preview.warnings.length > 0 && (
              <div className="rounded-lg border border-border p-3">
                <p className="font-medium">Worth knowing</p>
                <ul className="mt-1 grid list-disc gap-1 pl-5 text-muted">
                  {preview.warnings.slice(0, 12).map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
                {preview.warnings.length > 12 && <p className="mt-1 text-muted">And {preview.warnings.length - 12} more.</p>}
              </div>
            )}

            <div>
              <Button type="button" onClick={run} disabled={pending || kinds.length === 0 || (kinds.includes("subscribers") && !consent)}>
                {pending ? "Importing…" : "Import"}
              </Button>
              <p className="mt-2 text-xs text-muted">Anything already here is left as it is. Importing pictures can take a minute or two.</p>
            </div>
          </CardContent>
        </Card>
      )}

      {result && (
        <Card>
          <CardHeader>
            <CardTitle>Imported</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm" role="status">
            <ul className="grid gap-1">
              {(Object.keys(result.created) as ImportKind[])
                .filter((kind) => result.created[kind] + result.skipped[kind] > 0)
                .map((kind) => (
                  <li key={kind}>
                    <a href={WHERE[kind].href} className="font-medium text-secondary underline-offset-2 hover:underline">
                      {counted(result.created[kind], kind)}
                    </a>
                    {result.skipped[kind] > 0 && <span className="text-muted"> ({result.skipped[kind]} already here, skipped)</span>}
                  </li>
                ))}
              {result.imagesCopied > 0 && <li>{result.imagesCopied === 1 ? "1 picture" : `${result.imagesCopied} pictures`} copied to your Media Library</li>}
            </ul>
            {result.warnings.length > 0 && (
              <ul className="grid list-disc gap-1 pl-5 text-muted">
                {result.warnings.slice(0, 12).map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}
            <p className="text-muted">Imported shows and stories are live on your website now. Check them over, and add anything the old dashboard didn&apos;t share.</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

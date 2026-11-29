"use client";

import { Button, Input } from "@auvyra/ui";
import { Download, Upload } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { z } from "zod";
import { listVersionsAction, loadVersionAction } from "@/app/dashboard/site-actions";
import { THEMES } from "@/lib/branding";
import { siteConfigSchema, type BuilderValues } from "@/lib/site-config";
import { applyTemplate, SITE_TEMPLATES } from "@/lib/site-templates";
import { Group } from "./panels";

export function TemplatesPanel({ values, onApply }: { values: BuilderValues; onApply: (next: BuilderValues) => void }) {
  return (
    <Group title="Starter designs" hint="Sets your colors, fonts and homepage layout. Your words and pictures stay, and Undo brings the old look back.">
      <ul className="grid gap-2">
        {SITE_TEMPLATES.map((template) => {
          const { primaryColor, accentColor, theme } = template.fields;
          return (
            <li key={template.id}>
              <button type="button" aria-label={`Use the ${template.label} design`} onClick={() => onApply(applyTemplate(template, values))} className="flex w-full items-center gap-3 rounded-md border border-border p-2 text-left hover:border-primary">
                <span aria-hidden="true" className="grid h-12 w-16 shrink-0 content-end gap-1 rounded-sm border border-border-strong p-1.5" style={{ background: THEMES[theme].background }}>
                  <span className="h-1.5 w-full rounded-full" style={{ background: primaryColor }} />
                  <span className="h-1.5 w-2/3 rounded-full" style={{ background: accentColor }} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{template.label}</span>
                  <span className="block text-xs text-muted">{template.description}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Group>
  );
}

const FILE_KIND = "auvyra-site-design";

const designFileSchema = z.object({
  kind: z.literal(FILE_KIND),
  values: siteConfigSchema.extend({ logoUrl: z.string(), faviconUrl: z.string(), primaryColor: z.string(), accentColor: z.string(), font: z.string() }),
});

interface Version {
  id: string;
  savedAt: string;
  savedBy: string;
}

export function HistoryPanel({ values, onRestore }: { values: BuilderValues; onRestore: (next: BuilderValues) => void }) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let current = true;
    void listVersionsAction().then((list) => {
      if (current) setVersions(list);
    });
    return () => {
      current = false;
    };
  }, []);

  function restore(id: string) {
    setMessage(null);
    startTransition(async () => {
      const result = await loadVersionAction(id);
      if (!result.ok) {
        setMessage(result.message ?? "That version could not be opened.");
        return;
      }
      onRestore({ ...values, ...(result.values as Partial<BuilderValues>) });
      setMessage("Loaded into your draft. Publish it to make it live.");
    });
  }

  function exportDesign() {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ kind: FILE_KIND, values }, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "site-design.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function importDesign(file: File) {
    if (fileInput.current) fileInput.current.value = "";
    try {
      const parsed = designFileSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) throw new Error("not a design");
      onRestore({ ...values, ...(parsed.data.values as BuilderValues) });
      setMessage("Design imported into your draft.");
    } catch {
      setMessage("That file is not a site design from Auvyra.");
    }
  }

  return (
    <>
      <Group title="Published versions" hint="Every publish is kept here. Going back only changes your draft.">
        {versions === null ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : versions.length === 0 ? (
          <p className="text-sm text-muted">Nothing has been published from here yet.</p>
        ) : (
          <ul className="grid gap-1.5">
            {versions.map((version, index) => (
              <li key={version.id} className="flex items-center gap-2 rounded-md border border-border p-2">
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block truncate">
                    <time dateTime={version.savedAt}>{new Date(version.savedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</time>
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {version.savedBy}
                    {index === 0 && " · Live now"}
                  </span>
                </span>
                <Button type="button" variant="secondary" size="sm" disabled={pending} aria-label={`Go back to the version from ${new Date(version.savedAt).toLocaleString()}`} onClick={() => restore(version.id)}>
                  Open
                </Button>
              </li>
            ))}
          </ul>
        )}
        {message && (
          <p role="status" className="text-sm text-muted">
            {message}
          </p>
        )}
      </Group>
      <Group title="Move a design" hint="Save your design as a file, or bring one in from another Auvyra site.">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={exportDesign}>
            <Download aria-hidden="true" /> Export
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => fileInput.current?.click()}>
            <Upload aria-hidden="true" /> Import
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            aria-label="Import a design"
            className="sr-only"
            data-testid="design-input"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void importDesign(file);
            }}
          />
        </div>
      </Group>
    </>
  );
}

/** Filters the Add panel. Lives here so the panel itself stays about layout. */
export function AddSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <Input type="search" aria-label="Search designs" placeholder="Search, such as map or poll" className="h-9" value={value} onChange={(event) => onChange(event.target.value)} />;
}

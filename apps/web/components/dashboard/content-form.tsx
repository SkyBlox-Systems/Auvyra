"use client";

import { Badge, Button, Card, CardContent, Input, Textarea } from "@auvyra/ui";
import { Eye } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteContentAction, saveContentAction } from "@/app/dashboard/content-actions";
import type { FormResult } from "@/lib/forms";
import { contentLabels, publicPath, type ContentKind } from "@/lib/services/content-labels";
import { toSlug } from "@/lib/slug";
import { DeleteButton } from "./form-parts";
import { RichTextEditor } from "./rich-text-editor";
import { Field } from "./ui";

export interface ContentFormValues {
  id: string | null;
  title: string;
  slug: string;
  body: string;
  excerpt: string;
  category: string;
  tags: string[];
  featuredImageUrl: string;
  seoTitle: string;
  seoDescription: string;
  status: "draft" | "published";
  publishedAt: string | null;
  showInNavigation: boolean;
}

/** `datetime-local` works in the browser's own time zone, with no offset. */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function ContentForm({
  kind,
  initial,
  canPublish,
  canDelete,
}: {
  kind: ContentKind;
  initial: ContentFormValues;
  canPublish: boolean;
  canDelete: boolean;
}) {
  const router = useRouter();
  const label = contentLabels[kind];
  const [values, setValues] = useState({
    ...initial,
    tags: initial.tags.join(", "),
    publishedAt: toLocalInput(initial.publishedAt),
  });
  const [slugEdited, setSlugEdited] = useState(Boolean(initial.id));
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const set = <Key extends keyof typeof values>(key: Key, value: (typeof values)[Key]) =>
    setValues((current) => ({ ...current, [key]: value }));

  function save(status: "draft" | "published") {
    const input = {
      ...values,
      status,
      tags: values.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
      publishedAt: values.publishedAt ? new Date(values.publishedAt).toISOString() : null,
    };
    startTransition(async () => {
      const outcome = await saveContentAction(kind, initial.id, input);
      setResult(outcome.ok ? { ok: true, message: status === "published" ? "Published." : "Draft saved." } : outcome);
      if (outcome.ok) {
        set("status", status);
        if (!initial.id && outcome.id) router.replace(`/dashboard/${kind}/${outcome.id}`);
      }
    });
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save(values.status);
      }}
      className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]"
    >
      <div className="grid min-w-0 content-start gap-4">
        <Field label="Title" error={errors.title}>
          <Input
            required
            maxLength={200}
            value={values.title}
            aria-invalid={Boolean(errors.title)}
            onChange={(event) => {
              const title = event.target.value;
              setValues((current) => ({ ...current, title, slug: slugEdited ? current.slug : toSlug(title, "") }));
            }}
          />
        </Field>
        <div>
          <p className="mb-1.5 text-sm font-medium">Body</p>
          <RichTextEditor label="Body" value={values.body} onChange={(body) => set("body", body)} />
          {errors.body && <p className="mt-1.5 text-sm text-danger">{errors.body}</p>}
        </div>
        {kind === "articles" && (
          <Field label="Excerpt" hint="A short summary for listings and search results." error={errors.excerpt}>
            <Textarea maxLength={500} value={values.excerpt} onChange={(event) => set("excerpt", event.target.value)} />
          </Field>
        )}
      </div>

      <div className="grid content-start gap-4">
        <Card>
          <CardContent className="grid gap-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Publishing</p>
              <Badge variant={values.status === "published" ? "success" : "default"}>
                {values.status === "published" ? "Published" : "Draft"}
              </Badge>
            </div>
            <Field label="Publication date" hint="Leave blank to use the moment you publish. A future date schedules it." error={errors.publishedAt}>
              <Input
                type="datetime-local"
                value={values.publishedAt}
                onChange={(event) => set("publishedAt", event.target.value)}
              />
            </Field>
            {canPublish ? (
              <Button type="button" disabled={pending} onClick={() => save("published")}>
                {values.status === "published" ? "Update" : "Publish"}
              </Button>
            ) : (
              <p className="text-xs text-muted">An editor needs to publish this.</p>
            )}
            {(values.status === "draft" || canPublish) && (
              <Button type="button" variant="secondary" disabled={pending} onClick={() => save("draft")}>
                {values.status === "published" ? "Revert to draft" : "Save draft"}
              </Button>
            )}
            {initial.id && (
              <Button asChild variant="ghost">
                <Link href={`/dashboard/${kind}/${initial.id}/preview`}>
                  <Eye aria-hidden="true" /> Preview saved version
                </Link>
              </Button>
            )}
            {result?.message && (
              <p role="status" className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
                {result.message}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="grid gap-3">
            <Field label="Address" hint={publicPath(kind, values.slug || "…")} error={errors.slug}>
              <Input
                required
                value={values.slug}
                aria-invalid={Boolean(errors.slug)}
                onChange={(event) => {
                  setSlugEdited(true);
                  set("slug", event.target.value);
                }}
              />
            </Field>
            {kind === "pages" ? (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-primary" checked={values.showInNavigation} onChange={(event) => set("showInNavigation", event.target.checked)} />
                Show in the website menu
              </label>
            ) : (
              <Field label="Category" error={errors.category}>
                <Input maxLength={80} value={values.category} onChange={(event) => set("category", event.target.value)} />
              </Field>
            )}
            {kind === "articles" && (
              <Field label="Tags" hint="Separate with commas." error={errors.tags}>
                <Input value={values.tags} onChange={(event) => set("tags", event.target.value)} />
              </Field>
            )}
            {kind !== "pages" && (
              <Field label="Featured image URL" error={errors.featuredImageUrl}>
                <Input type="url" placeholder="https://" value={values.featuredImageUrl} onChange={(event) => set("featuredImageUrl", event.target.value)} />
              </Field>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="grid gap-3">
            <p className="text-sm font-medium">Search engines</p>
            <Field label="SEO title" error={errors.seoTitle}>
              <Input maxLength={70} value={values.seoTitle} onChange={(event) => set("seoTitle", event.target.value)} />
            </Field>
            <Field label="SEO description" error={errors.seoDescription}>
              <Textarea maxLength={170} value={values.seoDescription} onChange={(event) => set("seoDescription", event.target.value)} />
            </Field>
          </CardContent>
        </Card>

        {initial.id && canDelete && (
          <DeleteButton
            label={`Delete ${label.singular}`}
            onDelete={async () => {
              const outcome = await deleteContentAction(kind, initial.id!);
              if (outcome.ok) router.push(`/dashboard/${kind}`);
              return outcome;
            }}
          />
        )}
      </div>
    </form>
  );
}

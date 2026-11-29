"use client";

import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Input } from "@auvyra/ui";
import { ChevronLeft, ChevronRight, Images, Upload, X } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { uploadMediaAction } from "@/app/dashboard/admin-actions";
import { listMediaAction } from "@/app/dashboard/site-actions";
import { Field } from "@/components/dashboard/ui";

interface Choice {
  id: string;
  fileName: string;
  url: string;
}

/** Loaded when it opens, so a page full of image fields costs nothing until one is used. */
function MediaDialog({ onPick, onClose }: { onPick: (url: string) => void; onClose: () => void }) {
  const [items, setItems] = useState<Choice[] | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let current = true;
    void listMediaAction(page).then((result) => {
      if (!current) return;
      setItems(result.items);
      setTotalPages(result.totalPages);
    });
    return () => {
      current = false;
    };
  }, [page]);

  function upload(file: File) {
    const form = new FormData();
    form.set("file", file);
    setError(null);
    startTransition(async () => {
      const result = await uploadMediaAction(form);
      if (result.ok && result.id) onPick(`/media/${result.id}`);
      else setError(result.message ?? "That upload failed.");
      if (input.current) input.current.value = "";
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>Choose an image</DialogTitle>
        <DialogDescription>Pick from your Media Library, or upload a new one.</DialogDescription>
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            aria-label="Upload an image"
            className="sr-only"
            data-testid="picker-input"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) upload(file);
            }}
          />
          <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => input.current?.click()}>
            <Upload aria-hidden="true" /> {pending ? "Uploading…" : "Upload image"}
          </Button>
          <p className="text-xs text-muted">PNG, JPEG, GIF or WebP, up to 10 MB.</p>
        </div>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {items === null ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-muted">Nothing in your Media Library yet.</p>
        ) : (
          <ul className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
            {items.map((item) => (
              <li key={item.id}>
                <button type="button" aria-label={`Use ${item.fileName}`} onClick={() => onPick(item.url)} className="block w-full overflow-hidden rounded-md border border-border hover:border-primary">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={item.url} alt="" loading="lazy" className="aspect-square w-full bg-elevated object-cover" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {totalPages > 1 && (
          <div className="flex items-center justify-end gap-1">
            <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Previous images" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              <ChevronLeft aria-hidden="true" />
            </Button>
            <span className="text-xs text-muted tabular-nums">
              {page} of {totalPages}
            </span>
            <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="More images" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * An address plus a way to pick or upload an image. `absolute` is for branding,
 * which is used outside the site, in places a relative address cannot work.
 */
export function ImageField({ label, value, onChange, hint, error, absolute = false }: { label: string; value: string; onChange: (url: string) => void; hint?: string; error?: string; absolute?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="grid gap-1.5">
      <Field label={label} hint={hint} error={error}>
        <Input placeholder="https://" value={value} onChange={(event) => onChange(event.target.value)} />
      </Field>
      <div className="flex items-center gap-2">
        {value && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="" className="size-10 shrink-0 rounded-sm bg-elevated object-cover" />
        )}
        <Button type="button" variant="secondary" size="sm" aria-label={`Choose ${label}`} onClick={() => setOpen(true)}>
          <Images aria-hidden="true" /> Choose
        </Button>
        {value && (
          <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Clear ${label}`} onClick={() => onChange("")}>
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
      {open && (
        <MediaDialog
          onClose={() => setOpen(false)}
          onPick={(url) => {
            onChange(absolute ? `${window.location.origin}${url}` : url);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

"use client";

import { Button, Card } from "@auvyra/ui";
import { Check, Copy, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { deleteMediaAction, uploadMediaAction } from "@/app/dashboard/admin-actions";
import { DeleteButton } from "./form-parts";

export interface MediaItem {
  id: string;
  fileName: string;
  url: string;
  size: string;
  canDelete: boolean;
}

function CopyUrl({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={async () => {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check aria-hidden="true" className="text-success" /> : <Copy aria-hidden="true" />} Copy URL
    </Button>
  );
}

export function MediaLibrary({ items, canUpload }: { items: MediaItem[]; canUpload: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function upload(file: File) {
    const form = new FormData();
    form.set("file", file);
    setError(null);
    startTransition(async () => {
      const result = await uploadMediaAction(form);
      if (result.ok) router.refresh();
      else setError(result.message ?? "That upload failed.");
      if (input.current) input.current.value = "";
    });
  }

  return (
    <>
      {canUpload && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            aria-label="Choose an image"
            className="sr-only"
            data-testid="media-input"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) upload(file);
            }}
          />
          <Button type="button" disabled={pending} onClick={() => input.current?.click()}>
            <Upload aria-hidden="true" /> {pending ? "Uploading…" : "Upload image"}
          </Button>
          <p className="text-xs text-muted">PNG, JPEG, GIF or WebP, up to 10 MB.</p>
          {error && (
            <p role="alert" className="w-full text-sm text-danger">
              {error}
            </p>
          )}
        </div>
      )}
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {items.map((item) => (
          <li key={item.id}>
            <Card className="overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.url} alt={item.fileName} loading="lazy" className="aspect-video w-full bg-elevated object-cover" />
              <div className="p-3">
                <p className="truncate text-sm font-medium">{item.fileName}</p>
                <p className="text-xs text-muted">{item.size}</p>
                <div className="mt-2 flex flex-wrap items-center gap-1">
                  <CopyUrl url={item.url} />
                  {item.canDelete && (
                    <DeleteButton
                      label="Delete"
                      onDelete={async () => {
                        const result = await deleteMediaAction(item.id);
                        if (result.ok) router.refresh();
                        return result;
                      }}
                    />
                  )}
                </div>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}

"use client";

import { Badge, Button } from "@auvyra/ui";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { deleteContactAction, setContactStatusAction } from "@/app/dashboard/site-actions";
import { DeleteButton } from "./form-parts";

const badges = {
  new: { label: "New", variant: "primary" },
  read: { label: "Read", variant: "default" },
  archived: { label: "Archived", variant: "default" },
} as const;

export function ContactActions({ id, status }: { id: string; status: keyof typeof badges }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const change = (next: keyof typeof badges) =>
    startTransition(async () => {
      await setContactStatusAction(id, next);
      router.refresh();
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant={badges[status].variant}>{badges[status].label}</Badge>
      {status === "new" && (
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => change("read")}>
          Mark as read
        </Button>
      )}
      {status !== "archived" && (
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => change("archived")}>
          Archive
        </Button>
      )}
      <DeleteButton
        label="Delete"
        onDelete={async () => {
          const result = await deleteContactAction(id);
          if (result.ok) router.refresh();
          return result;
        }}
      />
    </div>
  );
}

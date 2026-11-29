"use client";

import { Button, Card, CardContent, CardHeader, CardTitle, Input } from "@auvyra/ui";
import { Send } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { hideChatAction, muteChatAction, postStaffChatAction } from "@/app/dashboard/chat-actions";
import { ChatLog, useChatFeed } from "@/components/station/live-chat";

/** The listener chat, with a reply box and moderation for whoever is on air. */
export function StudioChat() {
  const { messages, off, refresh } = useChatFeed();
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<{ ok: boolean; message?: string }>) =>
    startTransition(async () => {
      const result = await action();
      setNote(result.ok ? (result.message ?? null) : (result.message ?? "That did not work."));
      await refresh();
    });

  return (
    <Card className="h-fit">
      <CardHeader>
        <CardTitle>Live chat</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 p-0">
        {off ? (
          <p className="px-5 pb-5 text-sm text-muted">
            Live chat is off. Turn it on in the{" "}
            <Link href="/builder?tool=features" className="text-secondary underline underline-offset-2">
              Site Builder
            </Link>
            , under Features.
          </p>
        ) : (
          <>
            <ChatLog
              messages={messages}
              empty="No messages yet."
              actions={(message) =>
                message.staff ? null : (
                  <span className="mt-1 flex gap-1">
                    <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => run(() => hideChatAction(message.id))}>
                      Hide
                    </Button>
                    <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => run(() => muteChatAction(message.id))}>
                      Mute for a day
                    </Button>
                  </span>
                )
              }
            />
            <form
              className="flex gap-2 border-t border-border p-3"
              onSubmit={(event) => {
                event.preventDefault();
                run(async () => {
                  const result = await postStaffChatAction(text);
                  if (result.ok) setText("");
                  return result;
                });
              }}
            >
              <Input aria-label="Reply to the chat" placeholder="Reply as the presenter…" required maxLength={280} value={text} onChange={(event) => setText(event.target.value)} />
              <Button type="submit" size="icon" disabled={pending} aria-label="Send reply">
                <Send aria-hidden="true" />
              </Button>
            </form>
            {note && (
              <p role="status" className="px-3 pb-3 text-xs text-muted">
                {note}
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

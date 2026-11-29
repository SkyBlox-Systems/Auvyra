"use client";

import { Button, Card, CardContent, CardHeader, CardTitle, cn, Textarea } from "@auvyra/ui";
import { CircleCheck, MessageCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { supportConversationAction } from "@/app/dashboard/support-actions";
import type { SupportConversation, SupportMessage } from "@/lib/services/support";

/** How often an open conversation looks for new replies. */
const REFRESH_MS = 30_000;

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** One conversation: the messages, newest at the bottom, and a box to answer in. */
function Thread({ reference }: { reference: string }) {
  const [messages, setMessages] = useState<SupportMessage[] | null>(null);
  const [resolved, setResolved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, startTransition] = useTransition();
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(
    (text: string | null) =>
      supportConversationAction(reference, text).then((result) => {
        if (result.ok) {
          setMessages(result.messages);
          setResolved(result.state === "resolved");
          setProblem(null);
        } else setProblem(result.message);
        return result.ok;
      }),
    [reference],
  );

  useEffect(() => {
    void load(null);
    const timer = setInterval(() => {
      if (!document.hidden) void load(null);
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages?.length]);

  return (
    <div className="grid gap-3">
      {resolved && (
        <p role="status" className="flex items-start gap-2 rounded-lg border border-success/40 bg-success/10 p-3 text-sm">
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
          <span>
            <span className="font-medium">The Auvyra team has marked this resolved.</span> Still not right? Write below and it opens again.
          </span>
        </p>
      )}
      <div className="grid max-h-[28rem] gap-3 overflow-y-auto rounded-lg border border-border p-3" aria-live="polite" aria-label={`Conversation about ${reference}`} tabIndex={0}>
        {messages === null && !problem && <p className="text-sm text-muted">Loading…</p>}
        {messages?.map((message) => (
          <div key={message.id} className={cn("grid max-w-[85%] gap-1", message.from === "you" ? "justify-self-end text-right" : "justify-self-start")}>
            <p className="text-xs text-muted">
              {message.from === "team" ? message.name : "You"} · {when(message.at)}
            </p>
            <p className={cn("rounded-lg px-3 py-2 text-left text-sm whitespace-pre-wrap wrap-anywhere", message.from === "you" ? "bg-primary/15" : "bg-elevated")}>{message.text}</p>
          </div>
        ))}
        {messages !== null && !resolved && !messages.some((message) => message.from === "team") && <p className="text-sm text-muted">No reply yet. You&apos;ll be emailed when there is one, and it&apos;ll show here.</p>}
        <div ref={end} />
      </div>
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
      <form
        className="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(async () => {
            if (await load(draft)) setDraft("");
          });
        }}
      >
        <Textarea aria-label={`Reply about ${reference}`} rows={3} maxLength={5000} placeholder={resolved ? "Write to open it again…" : "Write a reply…"} value={draft} onChange={(event) => setDraft(event.target.value)} />
        <div>
          <Button type="submit" disabled={pending || !draft.trim()}>
            {pending ? "Sending…" : resolved ? "Send and reopen" : "Send reply"}
          </Button>
        </div>
      </form>
    </div>
  );
}

/** The station's conversations with the Auvyra team, from Get help reports. Opens the newest one. */
export function SupportConversations({ conversations }: { conversations: SupportConversation[] }) {
  // The one picked, or else the newest: a report sent just now opens by itself when the page refreshes.
  const [picked, setOpen] = useState<string | null>(null);
  const open = conversations.some((conversation) => conversation.reference === picked) ? picked : (conversations[0]?.reference ?? null);
  if (conversations.length === 0) return null;
  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageCircle className="size-4" aria-hidden="true" /> Your conversations with the Auvyra team
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {conversations.length > 1 && (
          <ul className="flex flex-wrap gap-2" aria-label="Conversations">
            {conversations.map((conversation) => (
              <li key={conversation.reference}>
                <Button type="button" size="sm" variant={open === conversation.reference ? "default" : "secondary"} aria-pressed={open === conversation.reference} onClick={() => setOpen(conversation.reference)}>
                  {conversation.reference}
                </Button>
              </li>
            ))}
          </ul>
        )}
        {conversations
          .filter((conversation) => conversation.reference === open)
          .map((conversation) => (
            <div key={conversation.reference} className="grid gap-2">
              <p className="text-sm text-muted">
                <span className="font-mono text-foreground">{conversation.reference}</span>, sent {when(conversation.sentAt)}: {conversation.about}
                {conversation.about.length >= 90 ? "…" : ""}
              </p>
              <Thread reference={conversation.reference} />
            </div>
          ))}
      </CardContent>
    </Card>
  );
}

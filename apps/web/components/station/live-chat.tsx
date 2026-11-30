"use client";

import { Badge, Button, Input } from "@auvyra/ui";
import { Send } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { sendChatAction } from "@/app/(station)/listener-actions";
import { formatRelative } from "@/lib/format";
import type { ChatMessage } from "@/lib/services/chat";
import { useAccount } from "./account-context";
import { useLanguage, useT } from "@/components/station/i18n";

const POLL_MS = 4000;
const MESSAGE_LENGTH = 280;
const NAME_KEY = "auvyra-chat-name";

function savedName(): string {
  try {
    return window.localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

function rememberName(name: string) {
  try {
    window.localStorage.setItem(NAME_KEY, name);
  } catch {
    // Private windows can refuse storage. The name is simply asked for again.
  }
}

/** The room, refreshed every few seconds while the page is open. */
export function useChatFeed() {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [off, setOff] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/chat", { cache: "no-store" });
      if (response.status === 404) return setOff(true);
      if (response.ok) {
        setOff(false);
        setMessages(((await response.json()) as { messages: ChatMessage[] }).messages);
      }
    } catch {
      // The next check tries again.
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [refresh]);

  return { messages, off, refresh };
}

export function ChatLog({ messages, actions, empty }: { messages: ChatMessage[] | null; actions?: (message: ChatMessage) => React.ReactNode; empty: string }) {
  const t = useT();
  const language = useLanguage();
  const log = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  // Follows new messages, unless someone has scrolled up to read.
  useLayoutEffect(() => {
    const element = log.current;
    if (element && pinned.current) element.scrollTop = element.scrollHeight;
  }, [messages]);

  // The log role goes on a wrapper: on the list itself it would take away the list, and the items with it.
  return (
    <div
      ref={log}
      role="log"
      aria-live="polite"
      aria-label={t("Chat messages")}
      onScroll={(event) => {
        const element = event.currentTarget;
        pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 40;
      }}
      className="max-h-80 min-h-40 overflow-y-auto p-3"
    >
      {messages === null ? (
        <p className="text-sm text-muted">{t("Loading the chat…")}</p>
      ) : messages.length === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <ol className="grid content-start gap-2.5">
          {messages.map((message) => (
            <li key={message.id} className="text-sm">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-medium wrap-anywhere">{message.name}</span>
                {message.staff && <Badge variant="primary">{t("Presenter")}</Badge>}
                <span className="text-xs text-muted">{formatRelative(new Date(message.createdAt), undefined, language)}</span>
              </p>
              <p className="mt-0.5 wrap-anywhere whitespace-pre-line text-muted">{message.message}</p>
              {actions?.(message)}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Live chat for listeners. Messages are plain text, kept for a day, and the team can hide or mute anyone. */
export function LiveChat() {
  const t = useT();
  const account = useAccount();
  const { messages, refresh } = useChatFeed();
  const [name, setName] = useState(account?.name ?? "");
  const [text, setText] = useState("");
  const [website, setWebsite] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (account) return;
    const stored = savedName();
    if (stored) setTimeout(() => setName(stored), 0);
  }, [account]);

  function send(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const result = await sendChatAction({ name, message: text, website });
      if (!result.ok) {
        setError(result.fields ? Object.values(result.fields)[0] ?? t("Check your message.") : (result.message ?? t("That did not send.")));
        return;
      }
      setError(null);
      setText("");
      if (!account) rememberName(name);
      await refresh();
    });
  }

  return (
    <div className="site-card overflow-hidden rounded-lg border border-border bg-surface">
      <ChatLog messages={messages} empty={t("No messages yet. Say hello!")} />
      <form onSubmit={send} className="grid gap-2 border-t border-border p-3">
        {!account && <Input aria-label={t("Your name")} placeholder={t("Your name")} required maxLength={40} value={name} onChange={(event) => setName(event.target.value)} />}
        <div className="flex gap-2">
          <Input aria-label={t("Your message")} placeholder={t("Say something…")} required maxLength={MESSAGE_LENGTH} value={text} onChange={(event) => setText(event.target.value)} />
          <Button type="submit" size="icon" disabled={pending} aria-label={t("Send message")}>
            <Send aria-hidden="true" />
          </Button>
        </div>
        {/* A trap for bots. People never see or reach it. */}
        <div aria-hidden="true" className="absolute -left-[9999px]">
          <label>
            Website
            <input name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} />
          </label>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs text-muted">
          <span role={error ? "alert" : undefined} className={error ? "text-danger" : undefined}>
            {error ?? t("Be kind. The team can remove messages.")}
          </span>
          <span className="tabular-nums">{MESSAGE_LENGTH - text.length}</span>
        </div>
      </form>
    </div>
  );
}

"use client";

import { Button, Card, CardContent, Input } from "@auvyra/ui";
import { useState, useTransition } from "react";
import { saveDiscordBotAction } from "@/app/dashboard/discord-bot-actions";
import type { FormResult } from "@/lib/forms";
import { WEBHOOK_EVENTS, type WebhookEvent } from "@/lib/webhook-events";
import { Field } from "./ui";

export interface DiscordBotFormProps {
  enabled: boolean;
  hasToken: boolean;
  botName: string;
  channelId: string;
  events: WebhookEvent[];
  presence: boolean;
  nowPlayingChannelId: string;
  voiceChannelId: string;
  staffChannelId: string;
  inviteUrl: string | null;
  status: { state: "off" | "connecting" | "ready" | "error"; servers: number; message: string } | null;
}

const STATUS_TEXT = {
  off: "Off",
  connecting: "Connecting to Discord…",
  ready: "Connected",
  error: "Not connected",
} as const;

const CHANNEL_HINT = "Right-click the channel in Discord, then Copy Channel ID. Leave empty to turn this off.";

export function DiscordBotForm({ enabled, hasToken, botName, channelId, events, presence, nowPlayingChannelId, voiceChannelId, staffChannelId, inviteUrl, status }: DiscordBotFormProps) {
  const [values, setValues] = useState({ enabled, token: "", channelId, events, presence, nowPlayingChannelId, voiceChannelId, staffChannelId });
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const set = (patch: Partial<typeof values>) => setValues((current) => ({ ...current, ...patch }));

  return (
    <form
      className="mt-4"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const outcome = await saveDiscordBotAction(values);
          setResult(outcome);
          if (outcome.ok) set({ token: "" });
        });
      }}
    >
      <Card>
        <CardContent className="grid gap-4">
          {status && enabled && (
            <p className={status.state === "ready" ? "text-sm text-success" : status.state === "error" ? "text-sm text-danger" : "text-sm text-muted"}>
              {STATUS_TEXT[status.state]}
              {status.state === "ready" && ` as ${botName || "your bot"}, in ${status.servers === 1 ? "1 server" : `${status.servers} servers`}.`}
              {status.message && status.state === "error" && ` ${status.message}`}
            </p>
          )}

          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={values.enabled} onChange={(event) => set({ enabled: event.target.checked })} />
            <span>
              <span className="block font-medium">Turn on the Discord bot</span>
              <span className="block text-muted">
                Plays your station in voice channels, answers commands such as /nowplaying, /schedule, /request, /shoutout, /poll and /remind, and can post when shows start. It runs on this server, so there&apos;s nothing else to host.
              </span>
            </span>
          </label>

          <Field
            label="Bot token"
            hint={hasToken ? `Saved and encrypted${botName ? ` (for ${botName})` : ""}. Leave empty to keep it.` : "In the Discord Developer Portal: your application, then Bot, then Reset Token."}
            error={errors.token}
          >
            <Input type="password" autoComplete="off" value={values.token} onChange={(event) => set({ token: event.target.value })} />
          </Field>

          {inviteUrl && (
            <div className="flex flex-wrap items-center gap-3 rounded-md border border-border p-3 text-sm">
              <p className="min-w-0 flex-1 text-muted">Add the bot to your Discord server. It asks only to see channels, read and post messages, and connect and speak in voice.</p>
              <Button asChild variant="secondary" size="sm">
                <a href={inviteUrl} target="_blank" rel="noopener noreferrer">
                  Add to a server
                </a>
              </Button>
            </div>
          )}

          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={values.presence} onChange={(event) => set({ presence: event.target.checked })} />
            <span>
              <span className="block font-medium">Show the song in the bot&apos;s status</span>
              <span className="block text-muted">&ldquo;Listening to&rdquo; the song on air, updated every half minute.</span>
            </span>
          </label>

          <fieldset className="grid gap-3 rounded-md border border-border p-3 text-sm">
            <legend className="px-1 font-medium">Posts in a channel</legend>
            <Field label="Channel ID" hint="Right-click the channel in Discord, then Copy Channel ID (turn on Developer Mode in Discord's Advanced settings to see it). Leave empty for no posts." error={errors.channelId}>
              <Input inputMode="numeric" autoComplete="off" value={values.channelId} onChange={(event) => set({ channelId: event.target.value })} />
            </Field>
            <div className="grid gap-2 sm:grid-cols-2">
              {(Object.keys(WEBHOOK_EVENTS) as WebhookEvent[]).map((event) => (
                <label key={event} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={values.events.includes(event)}
                    onChange={(change) => set({ events: change.target.checked ? [...values.events, event] : values.events.filter((item) => item !== event) })}
                  />
                  {WEBHOOK_EVENTS[event]}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="grid gap-4 rounded-md border border-border p-3 text-sm">
            <legend className="px-1 font-medium">More channels</legend>
            <p className="text-muted">To copy a channel&apos;s ID, turn on Developer Mode in Discord (Settings, Advanced), then right-click the channel.</p>
            <Field label="Live now-playing channel ID" hint={`The bot keeps one message there up to date with the song on air. ${CHANNEL_HINT}`} error={errors.nowPlayingChannelId}>
              <Input inputMode="numeric" autoComplete="off" value={values.nowPlayingChannelId} onChange={(event) => set({ nowPlayingChannelId: event.target.value })} />
            </Field>
            <Field label="All-day voice channel ID" hint={`The bot stays in this voice channel playing your station, and rejoins after a restart. ${CHANNEL_HINT}`} error={errors.voiceChannelId}>
              <Input inputMode="numeric" autoComplete="off" value={values.voiceChannelId} onChange={(event) => set({ voiceChannelId: event.target.value })} />
            </Field>
            <Field label="Staff channel ID" hint={`New shoutouts and song requests appear there, and anyone with Manage Messages in it can approve or hide shoutouts. Keep it private to your team. ${CHANNEL_HINT}`} error={errors.staffChannelId}>
              <Input inputMode="numeric" autoComplete="off" value={values.staffChannelId} onChange={(event) => set({ staffChannelId: event.target.value })} />
            </Field>
          </fieldset>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save Discord bot"}
            </Button>
            {result?.message && (
              <p role="status" className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
                {result.message}
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    </form>
  );
}

import { Badge } from "@auvyra/ui";
import type { Metadata } from "next";
import { DiscordActivityForm } from "@/components/dashboard/discord-activity-form";
import { DiscordBotForm } from "@/components/dashboard/discord-bot-form";
import { LiveSettingsForm } from "@/components/dashboard/live-settings-form";
import { EmailForm } from "@/components/dashboard/email-form";
import { LyricsTimingForm, SongDetailsForm } from "@/components/dashboard/song-details-form";
import { WebhooksForm } from "@/components/dashboard/webhooks-form";
import { Forbidden } from "@/components/dashboard/states";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { azuraCastConfigSchema, getPlayerView, type PlayerView } from "@/lib/azuracast";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { loadDiscordActivity, mappingTarget } from "@/lib/services/discord-activity";
import { botInviteUrl, botRuntime, loadDiscordBot } from "@/lib/services/discord-bot";
import { loadEmailSettings } from "@/lib/services/email";
import { detectLive, listLiveAccounts, loadLiveConfig } from "@/lib/services/live";
import { loadLyricsTiming } from "@/lib/services/lyrics-timing";
import { loadSongDetails } from "@/lib/services/song-details";
import { listWebhooks } from "@/lib/services/webhooks";
import { AzuraCastForm } from "./azuracast-form";

export const metadata: Metadata = { title: "Integrations" };

const statusBadge = {
  connected: { label: "Connected", variant: "success" },
  unverified: { label: "Not verified", variant: "warning" },
  error: { label: "Connection problem", variant: "danger" },
} as const;

export default async function IntegrationsPage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "integrations.manage")) return <Forbidden />;

  const db = await getDb();
  const [integration, email, webhooks, discord, player, songDetails, bot, lyricsTiming] = await Promise.all([
    db.integrations.find(station.id, "azuracast"),
    loadEmailSettings(db, station.id),
    listWebhooks(db, station.id),
    loadDiscordActivity(db),
    getPlayerView(station.id, false).catch((): PlayerView => ({ state: "unavailable" })),
    loadSongDetails(db),
    loadDiscordBot(db),
    loadLyricsTiming(db),
  ]);
  const [live, liveAccounts, liveDetected] = await Promise.all([loadLiveConfig(db, station.id), listLiveAccounts(db, station.id), detectLive(station.id)]);
  const appUrl = getEnv().APP_URL;
  const stream = player.state === "ok" ? player.streams[0]?.url : undefined;
  const discordMappings = {
    site: mappingTarget(appUrl),
    siteIsHttps: appUrl.startsWith("https://"),
    stream: stream ? mappingTarget(stream) : null,
    streamIsHttps: Boolean(stream?.startsWith("https://")),
  };
  const config = integration ? azuraCastConfigSchema.safeParse(integration.config).data : undefined;
  const badge = integration && statusBadge[integration.status];
  const emailBadge = email && statusBadge[email.status];

  return (
    <div className="max-w-2xl">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">AzuraCast</h1>
        {badge && <Badge variant={badge.variant}>{badge.label}</Badge>}
      </div>
      <p className="mt-1 text-sm text-muted">
        Connects {station.name} to your broadcasting server. Your API key is encrypted and never reaches the browser.
      </p>
      <AzuraCastForm saved={config ? { ...config, hasApiKey: Boolean(integration?.secret) } : null} />

      <div className="mt-10 flex flex-wrap items-center gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">Song details</h2>
        {songDetails.enabled && <Badge variant="success">On</Badge>}
      </div>
      <p className="mt-1 text-sm text-muted">Better song names and album art than your music files have, from MusicBrainz (no account needed) or your own Spotify app.</p>
      <SongDetailsForm enabled={songDetails.enabled} lyrics={songDetails.lyrics} spotify={songDetails.spotify} />
      <LyricsTimingForm timing={lyricsTiming} />

      <div className="mt-10 flex flex-wrap items-center gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">Email</h2>
        {emailBadge && <Badge variant={emailBadge.variant}>{emailBadge.label}</Badge>}
      </div>
      <p className="mt-1 text-sm text-muted">Lets Auvyra send newsletters, sign-up confirmations and alerts through your own mail server. Your password is encrypted and never reaches the browser.</p>
      <EmailForm saved={email} stationName={station.name} />

      <h2 className="mt-10 text-2xl font-semibold tracking-tight">Discord and webhooks</h2>
      <p className="mt-1 text-sm text-muted">Announce your shows, live DJs and new posts in a Discord channel, or send them to any app that takes a webhook, such as Zapier or Make.</p>
      <WebhooksForm saved={webhooks.map(({ id, name, format, events, hasUrl }) => ({ id, name, format, events, hasUrl }))} />

      <div className="mt-10 flex flex-wrap items-center gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">Discord Activity</h2>
        {discord.enabled && <Badge variant="success">On</Badge>}
      </div>
      <p className="mt-1 text-sm text-muted">Your station inside Discord, for listening together in a call, with what&apos;s playing on listeners&apos; profiles. You need a free application in the Discord Developer Portal.</p>
      <DiscordActivityForm enabled={discord.enabled} applicationId={discord.applicationId} hasSecret={discord.hasSecret} mappings={discordMappings} />

      <div className="mt-10 flex flex-wrap items-center gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">Discord bot</h2>
        {bot.enabled && <Badge variant="success">On</Badge>}
      </div>
      <p className="mt-1 text-sm text-muted">Your station&apos;s own bot in your Discord server: it plays the station in voice channels and answers commands. You need a free application with a bot in the Discord Developer Portal.</p>
      <DiscordBotForm
        enabled={bot.enabled}
        hasToken={bot.hasToken}
        botName={bot.botName}
        channelId={bot.channelId}
        events={bot.events}
        presence={bot.presence}
        nowPlayingChannelId={bot.nowPlayingChannelId}
        voiceChannelId={bot.voiceChannelId}
        staffChannelId={bot.staffChannelId}
        inviteUrl={bot.applicationId ? botInviteUrl(bot.applicationId) : null}
        status={botRuntime()?.status() ?? null}
      />

      <h2 className="mt-10 text-2xl font-semibold tracking-tight">Auvyra Live</h2>
      <p className="mt-1 text-sm text-muted">The Windows app your presenters broadcast with. They sign in with their Auvyra account and press Go live: no server address, port or DJ password to type. It needs an AzuraCast API key that may manage streamers.</p>
      <LiveSettingsForm initial={live} detected={liveDetected} defaultHost={config ? new URL(config.baseUrl).hostname : ""} accounts={liveAccounts} />
    </div>
  );
}

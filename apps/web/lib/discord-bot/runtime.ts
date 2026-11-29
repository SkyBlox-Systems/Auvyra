import "server-only";
import {
  ActivityType,
  ChannelType,
  Client,
  Events,
  GatewayIntentBits,
  MessageFlags,
  PermissionFlagsBits,
  type AutocompleteInteraction,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type Interaction,
} from "discord.js";
import { appSite, type AppSite } from "../app-api";
import { getPlayerView, getPublicRecentSongs, type PlayerView } from "../azuracast";
import { getEnv } from "../env";
import { getSongCatalog, likeCurrentTrackAs, searchCatalog, submitSongRequest } from "../listener-features";
import { getOnAir } from "../public-site";
import { castVote, pollResults, shoutoutData, submitShoutout } from "../services/community";
import { addReminder, discordBotConfig, loadBotState, saveBotState, takeDueReminders, type BotRuntime, type DiscordBotConfig } from "../services/discord-bot";
import type { WebhookEvent } from "../webhook-events";
import {
  announcementEmbed,
  clip,
  COMMANDS,
  createLimiter,
  historyEmbed,
  nowPlayingButtons,
  nowPlayingEmbed,
  parseButton,
  pollButtons,
  pollEmbed,
  presenceText,
  presentersEmbed,
  scheduleEmbed,
  shoutoutButtons,
  shoutoutEmbed,
  type ButtonRow,
  type Embed,
} from "./content";
import { ffmpegAvailable, leaveEmptyChannels, noteListeners, playingIn, startVoice, staysIn, stopAllVoice, stopVoice, voiceSessionCount } from "./voice";

/**
 * The station's Discord bot, running inside the station's server. It checks its settings every
 * minute (and at once when they're saved), and logs in, changes token or logs out to match. The
 * running bot is published on globalThis for the dashboard, announcements and the staff channel.
 */
const CHECK_MS = 60_000;
const PRESENCE_MS = 30_000;
const REMINDER_LEAD_MS = 15 * 60_000;

interface State {
  client: Client | null;
  token: string | null;
  config: DiscordBotConfig | null;
  status: { state: "off" | "connecting" | "ready" | "error"; message: string };
  timers: NodeJS.Timeout[];
  checking: Promise<void> | null;
  /** What the live "now playing" message last showed, so it's only edited when something changes. */
  lastShown: string;
}

function state(): State {
  const shared = globalThis as typeof globalThis & { __auvyraDiscordBotState?: State };
  shared.__auvyraDiscordBotState ??= { client: null, token: null, config: null, status: { state: "off", message: "" }, timers: [], checking: null, lastShown: "" };
  return shared.__auvyraDiscordBotState;
}

const requestLimit = createLimiter(3, 60_000);
const shoutoutLimit = createLimiter(3, 120_000);

async function site(): Promise<AppSite | null> {
  return appSite().catch(() => null);
}

/** discord.js takes Discord's own JSON for embeds and buttons. */
const message = (embeds: Embed[], components: ButtonRow[] = []) => ({ embeds, components, allowedMentions: { parse: [] } }) as { embeds: Embed[]; components: never[]; allowedMentions: { parse: never[] } };

async function reply(interaction: ChatInputCommandInteraction | ButtonInteraction, content: string, ephemeral = true) {
  const text = clip(content, 1900);
  // A deferred reply was already made public or private when it was deferred.
  if (interaction.deferred || interaction.replied) await interaction.editReply({ content: text, allowedMentions: { parse: [] } });
  else if (ephemeral) await interaction.reply({ content: text, allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
  else await interaction.reply({ content: text, allowedMentions: { parse: [] } });
}

/** The "now playing" card and its buttons, for /nowplaying and the live message. */
function nowPlayingMessage(station: AppSite, view: PlayerView | null) {
  const ok = view?.state === "ok" ? view : null;
  const siteUrl = getEnv().APP_URL;
  const embed = nowPlayingEmbed({
    station: station.station.name,
    siteUrl,
    color: station.station.branding.primaryColor,
    title: ok?.song?.title ?? null,
    artist: ok?.song?.artist ?? "",
    album: ok?.song?.album ?? "",
    art: ok?.song?.art ?? null,
    live: ok?.live.isLive ? ok.live.streamerName : "",
    listeners: ok?.listeners ?? null,
    next: ok?.next ? { title: ok.next.title, artist: ok.next.artist } : null,
    online: Boolean(ok?.isOnline),
  });
  const buttons = nowPlayingButtons({ siteUrl, requests: station.config.features.requests, title: ok?.song?.title ?? null, artist: ok?.song?.artist ?? "", spotify: ok?.song?.spotify });
  return message([embed], buttons);
}

async function openPoll(station: AppSite, voter: string | null) {
  const { items } = await station.db.records.list({ stationId: station.station.id, kind: "poll", status: "open" }, { perPage: 1 });
  return items[0] ? pollResults(station.db, items[0], voter) : null;
}

async function onCommand(interaction: ChatInputCommandInteraction) {
  const station = await site();
  if (!station) return reply(interaction, "The station isn't set up yet.");
  const { station: details, config } = station;
  const color = details.branding.primaryColor;

  switch (interaction.commandName) {
    case "nowplaying": {
      const view = await getPlayerView(details.id, config.showListenerCount).catch(() => null);
      return interaction.reply(nowPlayingMessage(station, view));
    }
    case "history": {
      const songs = await getPublicRecentSongs(details.id).catch(() => []);
      return interaction.reply(message([historyEmbed(details.name, songs, details.timezone, color)]));
    }
    case "schedule": {
      const onAir = await getOnAir(details.id).catch(() => null);
      const toShow = (show: { name: string; startsAt: Date; endsAt: Date; presenterNames: string }) => ({ name: show.name, startsAt: show.startsAt, endsAt: show.endsAt, presenters: show.presenterNames });
      return interaction.reply(message([scheduleEmbed(details.name, onAir?.current ? toShow(onAir.current) : null, (onAir?.weekAhead ?? []).map(toShow), details.timezone, color)]));
    }
    case "presenters": {
      const { items } = await station.db.presenters.list({ stationId: details.id, status: "active" }, { perPage: 15 });
      const plain = (html: string) => html.replace(/<[^>]+>/g, " ");
      return interaction.reply(message([presentersEmbed(details.name, items.map((item) => ({ name: item.name, slug: item.slug, bio: plain(item.bio ?? "") })), getEnv().APP_URL, color)]));
    }
    case "like": {
      if (!config.features.likes) return reply(interaction, `${details.name} doesn't have likes turned on.`);
      const result = await likeCurrentTrackAs(details.id, `discord:${interaction.user.id}`);
      if (!result.available) return reply(interaction, "Nothing is playing to like right now.");
      const likes = result.count === 1 ? "1 like" : `${result.count} likes`;
      return reply(interaction, result.liked ? `You already like ${result.title}. It has ${likes}.` : `Liked ${result.title}${result.artist ? ` by ${result.artist}` : ""}. It has ${likes}.`);
    }
    case "poll": {
      if (!config.features.polls) return reply(interaction, `${details.name} doesn't have a poll running.`);
      const voter = `discord:${interaction.user.id}`;
      const poll = await openPoll(station, voter);
      if (!poll) return reply(interaction, `${details.name} doesn't have a poll running.`);
      const voted = Boolean(poll.voted) || !poll.open;
      return interaction.reply({ ...message([pollEmbed(poll, voted, color)], voted ? [] : pollButtons(poll)), flags: MessageFlags.Ephemeral });
    }
    case "remind": {
      const value = interaction.options.getString("show", true);
      const onAir = await getOnAir(details.id).catch(() => null);
      const shows = onAir?.weekAhead ?? [];
      // From the suggestions, the value is the show's start time; typed freely, it's part of its name.
      const show = shows.find((item) => item.startsAt.toISOString() === value) ?? shows.find((item) => item.name.toLowerCase().includes(value.toLowerCase()));
      if (!show) return reply(interaction, "No show coming up matches that. Try the suggestions as you type.");
      const outcome = await addReminder(station.db, { userId: interaction.user.id, show: show.name, startsAt: show.startsAt.toISOString() });
      if (outcome === "full") return reply(interaction, "The bot has too many reminders waiting. Try again later.");
      if (outcome === "too-many") return reply(interaction, "You already have five reminders waiting, which is the most you can have at once.");
      const when = `<t:${Math.floor(show.startsAt.getTime() / 1000)}:F>`;
      return reply(interaction, outcome === "exists" ? `You already have a reminder for ${show.name}, ${when}.` : `Done. I'll message you 15 minutes before ${show.name} starts, ${when}. (Your direct messages need to be open to this server's members.)`);
    }
    case "listen": {
      const guild = interaction.guild;
      if (!guild) return reply(interaction, "Use /listen in a server, not in a direct message.");
      if (staysIn(guild.id)) return reply(interaction, `${details.name} is already playing in <#${playingIn(guild.id)}>, all day. Join it there.`);
      const chosen = interaction.options.getChannel("channel");
      const member = await guild.members.fetch(interaction.user.id).catch(() => null);
      const channelId = chosen?.id ?? member?.voice.channelId ?? null;
      if (!channelId) return reply(interaction, "Join a voice channel first, or pick one with the channel option.");
      if (!(await ffmpegAvailable())) return reply(interaction, "The station's server is missing FFmpeg, which the bot needs to play in voice. Its owner can update Auvyra to fix this.");
      const view = await getPlayerView(details.id, false).catch(() => null);
      const stream = view?.state === "ok" ? view.streams[0]?.url : undefined;
      if (!stream) return reply(interaction, `${details.name}'s stream isn't available right now.`);
      await interaction.deferReply();
      try {
        await startVoice({ guildId: guild.id, channelId, adapterCreator: guild.voiceAdapterCreator, streamUrl: stream });
        return reply(interaction, `Playing ${details.name} in <#${channelId}>. Use /stop to end it.`, false);
      } catch {
        return reply(interaction, "Couldn't join that voice channel. Check the bot can see it and has Connect and Speak permission there.", false);
      }
    }
    case "stop": {
      if (interaction.guildId && staysIn(interaction.guildId)) return reply(interaction, `${details.name} is set to play in <#${playingIn(interaction.guildId)}> all day. The station's owner can change that in the dashboard.`);
      if (!interaction.guildId || !stopVoice(interaction.guildId)) return reply(interaction, "The bot isn't playing here.");
      return reply(interaction, "Stopped.", false);
    }
    case "request": {
      if (!config.features.requests) return reply(interaction, `${details.name} isn't taking song requests right now.`);
      if (!requestLimit(interaction.user.id)) return reply(interaction, "That's a lot of requests. Please try again in a minute.");
      const value = interaction.options.getString("song", true);
      const catalog = await getSongCatalog(details.id);
      if (catalog.state !== "ok") return reply(interaction, `${details.name} isn't taking song requests right now.`);
      // From the suggestions, the value is the song's request ID; typed freely, it's a search.
      const song = catalog.songs.find((item) => item.requestId === value) ?? searchCatalog(catalog.songs, value)[0];
      if (!song) return reply(interaction, "No song matches that. Try the suggestions as you type.");
      const result = await submitSongRequest(details.id, song.requestId);
      return reply(interaction, result.ok ? `Requested ${song.title}${song.artist ? ` by ${song.artist}` : ""}. ${result.message}` : result.message);
    }
    case "shoutout": {
      if (!config.features.shoutouts) return reply(interaction, `${details.name} isn't taking shoutouts right now.`);
      if (!shoutoutLimit(interaction.user.id)) return reply(interaction, "That's a lot of messages. Please try again later.");
      const name = clip(interaction.member && "displayName" in interaction.member ? String(interaction.member.displayName) : interaction.user.globalName || interaction.user.username, 60);
      const result = await submitShoutout(station.db, details.id, { website: "", name, message: interaction.options.getString("message", true) }, station.system.moderation);
      const problem = !result.ok && result.fields ? Object.values(result.fields)[0] : undefined;
      return reply(interaction, result.ok ? (result.message ?? "Thanks. Your shoutout is on its way.") : (problem ?? result.message ?? "That didn't send."));
    }
  }
}

async function onAutocomplete(interaction: AutocompleteInteraction) {
  const station = await site();
  if (!station) return interaction.respond([]);
  const typed = interaction.options.getFocused();
  if (interaction.commandName === "remind") {
    const onAir = await getOnAir(station.station.id).catch(() => null);
    const time = new Intl.DateTimeFormat("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: station.station.timezone });
    const shows = (onAir?.weekAhead ?? []).filter((show) => show.name.toLowerCase().includes(typed.toLowerCase())).slice(0, 25);
    return interaction.respond(shows.map((show) => ({ name: clip(`${show.name} · ${time.format(show.startsAt)}`, 100), value: show.startsAt.toISOString() })));
  }
  if (!station.config.features.requests) return interaction.respond([]);
  const catalog = await getSongCatalog(station.station.id);
  if (catalog.state !== "ok") return interaction.respond([]);
  const matches = searchCatalog(catalog.songs, typed).slice(0, 25);
  return interaction.respond(matches.map((song) => ({ name: clip([song.title, song.artist].filter(Boolean).join(" · "), 100), value: song.requestId.slice(0, 100) })));
}

async function onButton(interaction: ButtonInteraction) {
  const button = parseButton(interaction.customId);
  const station = await site();
  if (!button || !station) return;
  const { db, station: details } = station;

  if (button.kind === "poll") {
    const result = await castVote(db, details.id, button.pollId, button.optionId, `discord:${interaction.user.id}`);
    if (!result.results) return reply(interaction, result.message ?? "That poll no longer exists.");
    return interaction.update(message([pollEmbed(result.results, true, details.branding.primaryColor)]));
  }

  // Approving or hiding a shoutout: only in the staff channel, by someone who can manage messages there.
  const config = state().config;
  if (!config?.staffChannelId || interaction.channelId !== config.staffChannelId) return reply(interaction, "Shoutouts are approved in the station's staff channel.");
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) return reply(interaction, "You need the Manage Messages permission in this channel to do that.");
  const record = await db.records.findById(button.id);
  const data = record?.stationId === details.id && record.kind === "shoutout" ? shoutoutData(record) : null;
  if (!record || !data) return interaction.update({ content: "That shoutout no longer exists.", embeds: [], components: [] });
  await db.records.update(record.id, { status: button.status });
  const by = interaction.member && "displayName" in interaction.member ? String(interaction.member.displayName) : interaction.user.username;
  return interaction.update(message([shoutoutEmbed({ name: data.name, message: data.message, status: button.status }, by)]));
}

async function registerCommands(guild: Guild) {
  await guild.commands.set(COMMANDS as unknown as Parameters<Guild["commands"]["set"]>[0]).catch(() => undefined);
}

/** Sends to one of the bot's channels, if it's set, exists and the bot may post there. */
async function sendTo(channelId: string, payload: ReturnType<typeof message>): Promise<string | null> {
  const { client } = state();
  if (!client?.isReady() || !channelId) return null;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.isSendable()) return null;
  const sent = await channel.send(payload).catch(() => null);
  return sent?.id ?? null;
}

/** The bot's status, and the live "now playing" message, each only when the song changes. */
async function updateNowPlaying() {
  const current = state();
  const { client, config } = current;
  if (!client?.isReady() || !config) return;
  const station = await site();
  if (!station) return;
  const view = await getPlayerView(station.station.id, station.config.showListenerCount).catch(() => null);
  const song = view?.state === "ok" ? view.song : null;

  if (config.presence) client.user.setPresence({ activities: [{ type: ActivityType.Listening, name: presenceText(song?.title, song?.artist, station.station.name) }], status: "online" });
  else client.user.setPresence({ activities: [], status: "online" });

  if (!config.nowPlayingChannelId) return;
  const ok = view?.state === "ok" ? view : null;
  const shown = [config.nowPlayingChannelId, song?.title, song?.artist, ok?.live.isLive ? ok.live.streamerName : "", ok?.isOnline, ok?.next?.title].join("|");
  if (shown === current.lastShown) return;
  const payload = nowPlayingMessage(station, view);
  const saved = await loadBotState(station.db);
  if (saved.nowPlaying?.channelId === config.nowPlayingChannelId) {
    const channel = await client.channels.fetch(config.nowPlayingChannelId).catch(() => null);
    const edited = channel?.isTextBased() ? await channel.messages.edit(saved.nowPlaying.messageId, payload).catch(() => null) : null;
    if (edited) {
      current.lastShown = shown;
      return;
    }
  }
  // No message yet (or it was deleted): post one, and remember it.
  const messageId = await sendTo(config.nowPlayingChannelId, payload);
  if (messageId) {
    await saveBotState(station.db, { ...(await loadBotState(station.db)), nowPlaying: { channelId: config.nowPlayingChannelId, messageId } });
    current.lastShown = shown;
  }
}

/** Keeps the bot in the station's all-day voice channel, rejoining after a restart or a drop. */
async function keepVoice() {
  const { client, config } = state();
  if (!client?.isReady() || !config?.voiceChannelId) return;
  const channel = await client.channels.fetch(config.voiceChannelId).catch(() => null);
  if (!channel || (channel.type !== ChannelType.GuildVoice && channel.type !== ChannelType.GuildStageVoice)) return;
  if (playingIn(channel.guild.id) === channel.id) return;
  if (!(await ffmpegAvailable())) return;
  const station = await site();
  const view = station ? await getPlayerView(station.station.id, false).catch(() => null) : null;
  const stream = view?.state === "ok" ? view.streams[0]?.url : undefined;
  if (!stream) return;
  await startVoice({ guildId: channel.guild.id, channelId: channel.id, adapterCreator: channel.guild.voiceAdapterCreator, streamUrl: stream, stay: true }).catch(() => undefined);
}

/** Sends the reminders now due, as direct messages. Someone with messages closed just misses theirs. */
async function sendReminders() {
  const { client } = state();
  if (!client?.isReady()) return;
  const station = await site();
  if (!station) return;
  const due = await takeDueReminders(station.db, new Date(), REMINDER_LEAD_MS);
  for (const reminder of due) {
    const starts = Math.floor(new Date(reminder.startsAt).getTime() / 1000);
    await client.users
      .send(reminder.userId, message([{ title: `${clip(reminder.show, 200)} starts soon`, description: `On ${station.station.name}, <t:${starts}:R>.`, url: `${getEnv().APP_URL.replace(/\/$/, "")}/listen`, color: undefined }]))
      .catch(() => undefined);
  }
}

async function logIn(config: DiscordBotConfig) {
  const current = state();
  current.status = { state: "connecting", message: "" };
  current.lastShown = "";
  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
  client.once(Events.ClientReady, async (ready) => {
    current.status = { state: "ready", message: `Signed in as ${ready.user.username}` };
    await Promise.all(ready.guilds.cache.map((guild) => registerCommands(guild)));
    void updateNowPlaying().catch(() => undefined);
    void keepVoice().catch(() => undefined);
  });
  client.on(Events.GuildCreate, (guild) => void registerCommands(guild));
  client.on(Events.InteractionCreate, (interaction: Interaction) => {
    if (interaction.isAutocomplete()) void onAutocomplete(interaction).catch(() => undefined);
    else if (interaction.isChatInputCommand()) void onCommand(interaction).catch(() => reply(interaction, "Something went wrong. Please try again.").catch(() => undefined));
    else if (interaction.isButton()) void onButton(interaction).catch(() => reply(interaction, "Something went wrong. Please try again.").catch(() => undefined));
  });
  // Leaves a voice channel a minute after the last person does.
  client.on(Events.VoiceStateUpdate, (before, after) => {
    for (const guild of new Set([before.guild, after.guild])) {
      const channelId = playingIn(guild.id);
      if (!channelId) continue;
      const channel = guild.channels.cache.get(channelId);
      const people = channel && channel.type !== ChannelType.GuildCategory && "members" in channel ? [...(channel.members as Map<string, { user: { bot: boolean } }>).values()].filter((member) => !member.user.bot).length : 0;
      noteListeners(guild.id, people);
    }
  });
  client.on(Events.Error, () => undefined);
  current.client = client;
  current.token = config.token;
  try {
    await client.login(config.token);
  } catch (error) {
    current.status = { state: "error", message: error instanceof Error && /token/i.test(error.message) ? "Discord refused the bot's token. Paste a new one." : "Couldn't connect to Discord. It tries again every minute." };
    await logOut(false);
  }
}

async function logOut(clearStatus = true) {
  const current = state();
  stopAllVoice();
  const client = current.client;
  current.client = null;
  current.token = null;
  if (client) await client.destroy().catch(() => undefined);
  if (clearStatus) current.status = { state: "off", message: "" };
}

/** Matches the running bot to the saved settings. */
async function check() {
  const current = state();
  if (current.checking) return current.checking;
  current.checking = (async () => {
    const station = await site();
    const config = station ? await discordBotConfig(station.db).catch(() => null) : null;
    const before = current.config;
    current.config = config;
    if (!config) return logOut();
    if (current.client && current.token === config.token && current.status.state !== "error") {
      // The all-day channel changed or was cleared: leave the old one.
      if (before && before.voiceChannelId !== config.voiceChannelId) stopAllVoice();
      void updateNowPlaying().catch(() => undefined);
      void keepVoice().catch(() => undefined);
      void sendReminders().catch(() => undefined);
      return;
    }
    await logOut(false);
    await logIn(config);
  })().finally(() => {
    current.checking = null;
  });
  return current.checking;
}

async function announce(event: WebhookEvent, announcement: { title: string; description?: string; url?: string; imageUrl?: string | null }) {
  const { config } = state();
  if (!config?.channelId || !config.events.includes(event)) return;
  const station = await site();
  await sendTo(config.channelId, message([announcementEmbed(announcement, station?.station.branding.primaryColor)]));
}

export function startDiscordBot(): void {
  const current = state();
  if (current.timers.length > 0) return;
  const runtime: BotRuntime = {
    status: () => ({ ...state().status, servers: state().client?.guilds.cache.size ?? 0 }),
    refresh: () => void check().catch(() => undefined),
    announce: (event, announcement) => announce(event, announcement).catch(() => undefined),
    shoutout: async (shoutout) => {
      const staff = state().config?.staffChannelId;
      if (staff) await sendTo(staff, message([shoutoutEmbed(shoutout)], shoutoutButtons(shoutout.id, shoutout.status))).catch(() => undefined);
    },
    songRequested: async (song) => {
      const staff = state().config?.staffChannelId;
      if (staff) await sendTo(staff, message([{ title: "Song requested", description: clip([song.title, song.artist].filter(Boolean).join(" · "), 300), color: 0x8b5cf6 }])).catch(() => undefined);
    },
  };
  (globalThis as typeof globalThis & { __auvyraDiscordBot?: BotRuntime }).__auvyraDiscordBot = runtime;
  current.timers.push(setInterval(() => void check().catch(() => undefined), CHECK_MS));
  current.timers.push(
    setInterval(() => {
      void updateNowPlaying().catch(() => undefined);
      leaveEmptyChannels();
    }, PRESENCE_MS),
  );
  for (const timer of current.timers) timer.unref?.();
  void check().catch(() => undefined);
}

/** For the dashboard's status line. */
export function voicePlaying(): number {
  return voiceSessionCount();
}

/**
 * What the Discord bot says: plain functions with no discord.js in them, so they can be tested.
 * Embeds are Discord's own JSON shape.
 */

export interface Embed {
  title?: string;
  description?: string;
  url?: string;
  color?: number;
  thumbnail?: { url: string };
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: { text: string };
  timestamp?: string;
}

export const clip = (value: string, length: number) => (value.length > length ? `${value.slice(0, length - 1)}…` : value);

/**
 * Text from listeners or track tags, made plain for Discord: its formatting characters are escaped,
 * so "[Sign in again](https://…)" shows as typed instead of as a link to somewhere else.
 */
export const plain = (value: string) => value.replace(/[\\*_~`|>#[\]()-]/g, (character) => `\\${character}`).replace(/@(everyone|here)/gi, "@\u200b$1");

/** The station's colour for embeds, if it's a hex colour. */
export function colorOf(hex: string | undefined): number | undefined {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return undefined;
  return Number.parseInt(hex.slice(1), 16);
}

/** Only https pictures: Discord won't show others, and http would be refused anyway. */
export const httpsOnly = (url: string | null | undefined) => (url && /^https:\/\//i.test(url) ? url : undefined);

export interface NowPlayingInfo {
  station: string;
  siteUrl: string;
  color?: string;
  title: string | null;
  artist: string;
  album: string;
  art: string | null;
  live: string;
  listeners: number | null;
  next: { title: string; artist: string } | null;
  online: boolean;
}

export function nowPlayingEmbed(info: NowPlayingInfo): Embed {
  if (!info.online) {
    return { title: `${info.station} is off air`, description: "Check back soon.", color: colorOf(info.color) };
  }
  const fields: Embed["fields"] = [];
  if (info.live) fields.push({ name: "Live", value: clip(plain(info.live), 100), inline: true });
  if (info.listeners !== null) fields.push({ name: "Listening", value: String(info.listeners), inline: true });
  if (info.next) fields.push({ name: "Up next", value: clip(plain([info.next.title, info.next.artist].filter(Boolean).join(" · ")), 200), inline: false });
  const thumbnail = httpsOnly(info.art);
  return {
    title: clip(plain(info.title || "Live radio"), 256),
    description: clip(plain([info.artist, info.album && info.album !== info.title ? info.album : ""].filter(Boolean).join("\n") || info.station), 1000),
    url: info.siteUrl,
    color: colorOf(info.color),
    ...(thumbnail ? { thumbnail: { url: thumbnail } } : {}),
    ...(fields.length ? { fields } : {}),
    footer: { text: clip(`${info.station} · /listen to play it here`, 200) },
  };
}

export interface ShowInfo {
  name: string;
  startsAt: Date;
  endsAt: Date;
  presenters: string;
}

export function scheduleEmbed(station: string, current: ShowInfo | null, upcoming: ShowInfo[], timezone: string, color?: string): Embed {
  const time = (date: Date) => new Intl.DateTimeFormat("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(date);
  const line = (show: ShowInfo) => `**${clip(show.name, 80)}**${show.presenters ? ` with ${clip(show.presenters, 60)}` : ""}`;
  const fields: Embed["fields"] = [];
  if (current) fields.push({ name: "On air now", value: `${line(current)}\nUntil ${time(current.endsAt)}` });
  if (upcoming.length) fields.push({ name: "Coming up", value: upcoming.slice(0, 6).map((show) => `${time(show.startsAt)} · ${line(show)}`).join("\n") });
  return {
    title: `${station} schedule`,
    description: fields.length ? `Times in ${timezone.replace(/_/g, " ")}` : "Nothing is scheduled for the week ahead.",
    color: colorOf(color),
    ...(fields.length ? { fields } : {}),
  };
}

/** The bot's status line: "Listening to Song – Artist". */
export function presenceText(title: string | null | undefined, artist: string | null | undefined, station: string): string {
  return clip([title, artist].filter(Boolean).join(" – ") || station, 120);
}

/** An announcement (a show starting, a DJ going live) as an embed. */
export function announcementEmbed(announcement: { title: string; description?: string; url?: string; imageUrl?: string | null }, color?: string): Embed {
  const thumbnail = httpsOnly(announcement.imageUrl);
  return {
    title: clip(announcement.title, 256),
    ...(announcement.description ? { description: clip(announcement.description, 2000) } : {}),
    ...(announcement.url ? { url: announcement.url } : {}),
    ...(thumbnail ? { thumbnail: { url: thumbnail } } : {}),
    color: colorOf(color),
    timestamp: new Date().toISOString(),
  };
}

/** Slash commands, in Discord's JSON. Registered in each server the bot is in, so they appear at once. */
export const COMMANDS = [
  {
    name: "listen",
    description: "Play the station in a voice channel",
    options: [{ type: 7, name: "channel", description: "The voice channel (yours, if you leave this out)", required: false, channel_types: [2, 13] }],
  },
  { name: "stop", description: "Stop playing the station and leave the voice channel" },
  { name: "nowplaying", description: "What's playing on the station now" },
  { name: "history", description: "The songs played most recently" },
  { name: "like", description: "Like the song that's playing now" },
  { name: "schedule", description: "What's on now, and coming up" },
  { name: "presenters", description: "Who presents on the station" },
  { name: "poll", description: "Vote in the station's poll" },
  {
    name: "remind",
    description: "Get a message 15 minutes before a show starts",
    options: [{ type: 3, name: "show", description: "Pick a show coming up this week", required: true, autocomplete: true, max_length: 100 }],
  },
  {
    name: "request",
    description: "Request a song",
    options: [{ type: 3, name: "song", description: "Search by title or artist", required: true, autocomplete: true, max_length: 100 }],
  },
  {
    name: "shoutout",
    description: "Send a shoutout to the presenter",
    options: [{ type: 3, name: "message", description: "Your message", required: true, min_length: 3, max_length: 280 }],
  },
] as const;

/** A simple per-person limit for requests and shoutouts, on top of the station's own. */
export function createLimiter(limit: number, windowMs: number, now: () => number = Date.now) {
  const hits = new Map<string, number[]>();
  return (key: string): boolean => {
    const recent = (hits.get(key) ?? []).filter((at) => now() - at < windowMs);
    if (recent.length >= limit) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now());
    hits.set(key, recent);
    if (hits.size > 5000) hits.clear();
    return true;
  };
}

/** Discord's message components, as JSON: rows of buttons. */
export interface ButtonRow {
  type: 1;
  components: ({ type: 2; style: 5; label: string; url: string } | { type: 2; style: 1 | 2 | 3 | 4; label: string; custom_id: string; disabled?: boolean })[];
}

const linkButton = (label: string, url: string) => ({ type: 2 as const, style: 5 as const, label: clip(label, 80), url });

/** Under "now playing": the station's website, its request page, and the song on Spotify. Only https links. */
export function nowPlayingButtons(info: { siteUrl: string; requests: boolean; title: string | null; artist: string; spotify?: string }): ButtonRow[] {
  const buttons: ButtonRow["components"] = [];
  const site = info.siteUrl.replace(/\/$/, "");
  if (/^https:\/\//i.test(site)) {
    buttons.push(linkButton("Listen on the website", `${site}/listen`));
    if (info.requests) buttons.push(linkButton("Request a song", `${site}/requests`));
  }
  if (info.spotify && /^https:\/\/open\.spotify\.com\/track\/[A-Za-z0-9]+$/.test(info.spotify)) buttons.push(linkButton("Listen on Spotify", info.spotify));
  else if (info.title && info.artist) {
    const search = `https://open.spotify.com/search/${encodeURIComponent(`${info.artist} ${info.title}`)}`;
    if (search.length <= 512) buttons.push(linkButton("Find on Spotify", search));
  }
  return buttons.length ? [{ type: 1, components: buttons }] : [];
}

export function historyEmbed(station: string, songs: { title: string; artist: string; playedAt: number }[], timezone: string, color?: string): Embed {
  const time = (seconds: number) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(new Date(seconds * 1000));
  return {
    title: `Recently played on ${station}`,
    description: songs.length
      ? songs
          .slice(0, 10)
          .map((song) => `\`${time(song.playedAt)}\` **${clip(song.title, 80)}**${song.artist ? ` · ${clip(song.artist, 60)}` : ""}`)
          .join("\n")
      : "Nothing has played yet.",
    color: colorOf(color),
  };
}

export function presentersEmbed(station: string, presenters: { name: string; slug: string; bio: string }[], siteUrl: string, color?: string): Embed {
  const site = siteUrl.replace(/\/$/, "");
  const linked = /^https:\/\//i.test(site);
  return {
    title: `${station}'s presenters`,
    description: presenters.length
      ? presenters
          .slice(0, 15)
          .map((presenter) => `${linked ? `[**${clip(presenter.name, 60)}**](${site}/presenters/${presenter.slug})` : `**${clip(presenter.name, 60)}**`}${presenter.bio ? `\n${clip(presenter.bio.replace(/\s+/g, " "), 120)}` : ""}`)
          .join("\n\n")
      : "No presenters are listed yet.",
    color: colorOf(color),
  };
}

export interface PollInfo {
  id: string;
  question: string;
  open: boolean;
  total: number;
  options: { id: string; label: string; votes: number; percent: number }[];
}

/** A poll: the question, and the results as bars once `showResults` (after voting, or when it's closed). */
export function pollEmbed(poll: PollInfo, showResults: boolean, color?: string): Embed {
  const bar = (percent: number) => "█".repeat(Math.round(percent / 10)).padEnd(10, "░");
  return {
    title: clip(poll.question, 256),
    description: showResults
      ? poll.options.map((option) => `**${clip(option.label, 80)}**\n${bar(option.percent)} ${option.percent}% (${option.votes})`).join("\n")
      : "Choose one below. You get one vote.",
    color: colorOf(color),
    footer: { text: `${poll.total === 1 ? "1 vote" : `${poll.total} votes`}${poll.open ? "" : " · Closed"}` },
  };
}

/** One button per option, five to a row, which is Discord's limit; at most 25 options. */
export function pollButtons(poll: PollInfo): ButtonRow[] {
  if (!poll.open) return [];
  const rows: ButtonRow[] = [];
  poll.options.slice(0, 25).forEach((option, index) => {
    if (index % 5 === 0) rows.push({ type: 1, components: [] });
    rows.at(-1)!.components.push({ type: 2, style: 2, label: clip(option.label, 80), custom_id: `poll:${poll.id}:${option.id}`.slice(0, 100) });
  });
  return rows;
}

/** A shoutout in the staff channel, with Approve and Hide while it waits. */
export function shoutoutEmbed(shoutout: { name: string; message: string; status: string }, by?: string): Embed {
  const state = shoutout.status === "approved" ? "Approved" : shoutout.status === "hidden" ? "Hidden" : "Waiting for approval";
  return {
    title: `Shoutout from ${clip(plain(shoutout.name), 80)}`,
    description: clip(plain(shoutout.message), 1000),
    color: shoutout.status === "approved" ? 0x34d399 : shoutout.status === "hidden" ? 0x94a3b8 : 0xfbbf24,
    footer: { text: by ? `${state} by ${clip(by, 60)}` : state },
  };
}

export function shoutoutButtons(id: string, status: string): ButtonRow[] {
  if (status !== "pending") return [];
  return [
    {
      type: 1,
      components: [
        { type: 2, style: 3, label: "Approve", custom_id: `shout:approved:${id}` },
        { type: 2, style: 2, label: "Hide", custom_id: `shout:hidden:${id}` },
      ],
    },
  ];
}

/** What a button's custom_id means: a poll vote, or a decision on a shoutout. Anything else is ignored. */
export function parseButton(customId: string): { kind: "poll"; pollId: string; optionId: string } | { kind: "shoutout"; status: "approved" | "hidden"; id: string } | null {
  const [kind, a, b] = customId.split(":");
  if (kind === "poll" && a && b) return { kind: "poll", pollId: a, optionId: b };
  if (kind === "shout" && (a === "approved" || a === "hidden") && b) return { kind: "shoutout", status: a, id: b };
  return null;
}

import { spawn, type ChildProcess } from "node:child_process";
import {
  AudioPlayerStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionStatus,
  type AudioPlayer,
  type DiscordGatewayAdapterCreator,
  type VoiceConnection,
} from "@discordjs/voice";

/**
 * The station in a voice channel. FFmpeg reads the station's stream and encodes it to Opus, which
 * Discord plays as it is. When the stream drops, FFmpeg reconnects by itself, and if it gives up the
 * bot starts it again a few seconds later, until someone stops it or the channel empties.
 */
interface Session {
  connection: VoiceConnection;
  player: AudioPlayer;
  ffmpeg: ChildProcess | null;
  stopped: boolean;
  channelId: string;
  emptySince: number | null;
  /** The station's all-day channel: the bot doesn't leave it when it empties. */
  stay: boolean;
}

const RESTART_MS = 3000;

function sessions(): Map<string, Session> {
  const shared = globalThis as typeof globalThis & { __auvyraVoice?: Map<string, Session> };
  shared.__auvyraVoice ??= new Map();
  return shared.__auvyraVoice;
}

/** Checks FFmpeg is installed, so /listen can say so rather than going quiet. */
/** True for an http or https address, and nothing else. */
export function isWebStream(address: string): boolean {
  try {
    const { protocol } = new URL(address);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

export function ffmpegAvailable(): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = spawn(/*turbopackIgnore: true*/ process.env.FFMPEG_PATH || "ffmpeg", ["-version"], { stdio: "ignore" });
    probe.on("error", () => resolve(false));
    probe.on("exit", (code) => resolve(code === 0));
  });
}

export async function startVoice(options: { guildId: string; channelId: string; adapterCreator: DiscordGatewayAdapterCreator; streamUrl: string; stay?: boolean }): Promise<void> {
  stopVoice(options.guildId);
  const connection = joinVoiceChannel({ guildId: options.guildId, channelId: options.channelId, adapterCreator: options.adapterCreator, selfDeaf: true });
  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
  } catch (error) {
    connection.destroy();
    throw error;
  }
  const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } });
  connection.subscribe(player);
  const session: Session = { connection, player, ffmpeg: null, stopped: false, channelId: options.channelId, emptySince: null, stay: options.stay === true };
  sessions().set(options.guildId, session);

  const play = () => {
    if (session.stopped) return;
    // Only ever a web stream. The address comes from AzuraCast, and FFmpeg would otherwise also open
    // files and other kinds of address if it were handed one.
    if (!isWebStream(options.streamUrl)) return;
    const ffmpeg = spawn(
      /*turbopackIgnore: true*/ process.env.FFMPEG_PATH || "ffmpeg",
      [
        ...["-protocol_whitelist", "http,https,tcp,tls,crypto"],
        ...["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_on_network_error", "1", "-reconnect_delay_max", "10"],
        ...["-i", options.streamUrl, "-vn", "-c:a", "libopus", "-b:a", "128k", "-ar", "48000", "-ac", "2", "-f", "ogg", "-loglevel", "error", "pipe:1"],
      ],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    session.ffmpeg = ffmpeg;
    ffmpeg.on("error", () => undefined);
    player.play(createAudioResource(ffmpeg.stdout!, { inputType: StreamType.OggOpus }));
  };
  const again = () => {
    session.ffmpeg?.kill();
    session.ffmpeg = null;
    if (!session.stopped) setTimeout(play, RESTART_MS);
  };
  player.on(AudioPlayerStatus.Idle, again);
  player.on("error", again);

  // Discord sometimes moves the bot between voice servers; give it a moment to come back.
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      await Promise.race([entersState(connection, VoiceConnectionStatus.Signalling, 5000), entersState(connection, VoiceConnectionStatus.Connecting, 5000)]);
    } catch {
      stopVoice(options.guildId);
    }
  });
  play();
}

export function stopVoice(guildId: string): boolean {
  const session = sessions().get(guildId);
  if (!session) return false;
  session.stopped = true;
  session.ffmpeg?.kill();
  session.player.stop(true);
  try {
    session.connection.destroy();
  } catch {
    // Already gone.
  }
  sessions().delete(guildId);
  return true;
}

export function stopAllVoice(): void {
  for (const guildId of [...sessions().keys()]) stopVoice(guildId);
}

/** The voice channel the bot is playing in, in a server, if any. */
export function playingIn(guildId: string): string | null {
  return sessions().get(guildId)?.channelId ?? null;
}

/** Called as people leave and join: after a minute alone, the bot stops and leaves. */
export function noteListeners(guildId: string, people: number): void {
  const session = sessions().get(guildId);
  if (!session) return;
  if (people > 0) {
    session.emptySince = null;
    return;
  }
  session.emptySince ??= Date.now();
}

export function leaveEmptyChannels(now = Date.now()): void {
  for (const [guildId, session] of sessions()) {
    if (!session.stay && session.emptySince !== null && now - session.emptySince > 60_000) stopVoice(guildId);
  }
}

/** True when the bot is in this server's all-day channel, which /stop leaves alone. */
export function staysIn(guildId: string): boolean {
  return sessions().get(guildId)?.stay === true;
}

export function voiceSessionCount(): number {
  return sessions().size;
}

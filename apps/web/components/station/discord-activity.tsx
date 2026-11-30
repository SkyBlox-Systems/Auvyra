"use client";

import { attemptRemap, DiscordSDK } from "@discord/embedded-app-sdk";
import { Button } from "@auvyra/ui";
import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PlayerView } from "@/lib/azuracast";
import { useT } from "@/components/station/i18n";

/**
 * The station's player inside Discord. It connects to Discord, signs the listener in so their
 * profile can say what they're listening to, and plays the stream through the "/stream" URL
 * mapping, since an Activity can only reach other sites through Discord's proxy.
 */
const CHECK_MS = 15_000;
const LISTENING = 2;

type Presence = "connecting" | "on" | "off";

export function DiscordActivity({
  applicationId,
  stationName,
  logoUrl,
  initial,
  inDiscord,
  siteOrigin,
}: {
  applicationId: string;
  stationName: string;
  logoUrl: string | null;
  initial: PlayerView;
  /** Opened by Discord, rather than straight at /discord-activity to try it. */
  inDiscord: boolean;
  /** The station's own address, whose pictures Discord reaches through the "/" mapping. */
  siteOrigin: string;
}) {
  const t = useT();
  const sdk = useRef<DiscordSDK | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [view, setView] = useState<PlayerView>(initial);
  const [playing, setPlaying] = useState(false);
  const [presence, setPresence] = useState<Presence>(inDiscord ? "connecting" : "off");
  const [problem, setProblem] = useState<string | null>(null);
  /** Why the listening status is off, so it can be put right. */
  const [presenceWhy, setPresenceWhy] = useState<string | null>(null);

  // Connect to Discord, then sign in for the listening status. Listening works either way.
  useEffect(() => {
    if (!inDiscord) return;
    let cancelled = false;
    (async () => {
      const off = (why: string, detail?: unknown) => {
        if (detail !== undefined) console.error("Discord Activity:", why, detail);
        if (cancelled) return;
        setPresenceWhy(why);
        setPresence("off");
      };
      const discord = new DiscordSDK(applicationId);
      sdk.current = discord;
      try {
        await discord.ready();
      } catch (error) {
        return off("Couldn't connect to Discord.", error);
      }
      let code: string;
      try {
        ({ code } = await discord.commands.authorize({ client_id: applicationId, response_type: "code", state: "", prompt: "none", scope: ["identify", "rpc.activities.write"] }));
      } catch (error) {
        return off("Discord wasn't allowed to share what you're listening to.", error);
      }
      let response: Response;
      try {
        response = await fetch("/api/discord/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
      } catch (error) {
        return off("Couldn't reach the station to finish signing in.", error);
      }
      const { access_token } = ((await response.json().catch(() => ({}))) as { access_token?: string }) ?? {};
      if (!response.ok || !access_token) {
        return off(
          response.status === 404
            ? "The station hasn't finished setting up its Discord Activity."
            : response.status === 400
              ? `Discord refused the sign-in (${response.status}). Check the station's client secret.`
              : `Signing in didn't finish (${response.status}).`,
        );
      }
      try {
        await discord.commands.authenticate({ access_token });
      } catch (error) {
        return off("Discord didn't accept the sign-in.", error);
      }
      if (!cancelled) setPresence("on");
    })().catch((error: unknown) => {
      console.error("Discord Activity:", error);
      if (!cancelled) setPresence("off");
    });
    return () => {
      cancelled = true;
    };
  }, [applicationId, inDiscord]);

  // What's on, from the station's own public player data.
  useEffect(() => {
    const check = () =>
      fetch("/api/public/player")
        .then((response) => response.json() as Promise<PlayerView>)
        .then(setView)
        .catch(() => undefined);
    const timer = setInterval(check, CHECK_MS);
    return () => clearInterval(timer);
  }, []);

  const song = view.state === "ok" ? view.song : null;

  // The listener's profile shows the station and the song while they listen.
  useEffect(() => {
    const discord = sdk.current;
    if (presence !== "on" || !discord) return;
    const art = song?.art && /^https:\/\//.test(song.art) ? song.art : logoUrl && /^https:\/\//.test(logoUrl) ? logoUrl : undefined;
    void discord.commands
      .setActivity({
        activity: playing
          ? {
              type: LISTENING,
              details: song?.title ? song.title.slice(0, 128) : stationName.slice(0, 128),
              state: (song?.artist ? `${song.artist} · ${stationName}` : stationName).slice(0, 128),
              assets: art ? { large_image: art, large_text: stationName.slice(0, 128) } : undefined,
            }
          : { type: LISTENING, details: stationName.slice(0, 128), state: "Paused" },
      })
      .catch(() => undefined);
  }, [presence, playing, song?.title, song?.artist, song?.art, stationName, logoUrl]);

  /**
   * A picture as the Activity can load it. Inside Discord everything has to come from the Activity's own
   * address: the station's pictures through "/", the stream's album art through "/stream".
   */
  function viaDiscord(url: string | null | undefined): string | null {
    if (!url || !inDiscord) return url ?? null;
    try {
      const parsed = new URL(url);
      // A stream passed through the station has an address on the station itself, with no host of its own.
      const first = view.state === "ok" ? view.streams[0]?.url : undefined;
      const streamHost = first && !first.startsWith("/") ? new URL(first).host : null;
      if (parsed.origin === siteOrigin) return `${parsed.pathname}${parsed.search}`;
      if (parsed.host === streamHost) return `/stream${parsed.pathname}${parsed.search}`;
      return null;
    } catch {
      return null;
    }
  }
  const picture = viaDiscord(song?.art) ?? viaDiscord(logoUrl);

  function toggle() {
    const element = audio.current;
    if (!element) return;
    if (playing) {
      element.pause();
      element.removeAttribute("src");
      element.load();
      setPlaying(false);
      return;
    }
    const stream = view.state === "ok" ? view.streams[0]?.url : undefined;
    if (!stream) {
      setProblem("The stream isn't available right now.");
      return;
    }
    // In Discord a stream from AzuraCast goes through the "/stream" mapping; elsewhere it plays directly.
    // One passed through the station is already on it, so the "/" mapping covers it as it is.
    const onStation = stream.startsWith("/");
    const target = onStation ? null : new URL(stream);
    const source = inDiscord && target ? attemptRemap({ url: target, mappings: [{ prefix: "/stream", target: target.host }] }).toString() : stream;
    element.src = source;
    setProblem(null);
    element
      .play()
      .then(() => setPlaying(true))
      .catch(() => setProblem("Discord didn't let the stream start. Check the station's /stream URL mapping, then try again."));
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-background p-6 text-foreground">
      <div className="grid w-full max-w-md justify-items-center gap-5 text-center">
        {picture ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={picture} alt="" className="size-56 rounded-2xl object-cover" />
        ) : (
          <div className="grid size-56 place-items-center rounded-2xl bg-primary text-6xl font-bold text-primary-foreground">{stationName.slice(0, 1)}</div>
        )}
        <div>
          <p className="text-sm text-muted">{stationName}</p>
          {view.state === "ok" && view.live.isLive && <p className="font-semibold text-secondary">{t("Live: {name}", { name: view.live.host?.name || view.live.streamerName })}</p>}
          <h1 className="mt-1 text-2xl font-semibold">{song?.title || stationName}</h1>
          {song?.artist && <p className="text-muted">{song.artist}</p>}
        </div>
        <Button size="lg" onClick={toggle} aria-label={playing ? t("Stop {station}", { station: stationName }) : t("Listen to {station}", { station: stationName })}>
          {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          {playing ? t("Stop") : t("Listen")}
        </Button>
        {problem && (
          <p role="status" className="text-sm text-danger">
            {t(problem)}
          </p>
        )}
        <p className="text-xs text-muted">
          {presence === "on"
            ? t("Your Discord profile shows what you're listening to.")
            : presence === "connecting"
              ? t("Connecting to Discord…")
              : `${t("Listening here won't show on your Discord profile.")}${presenceWhy ? ` ${t(presenceWhy)}` : ""}`}
        </p>
        <audio ref={audio} onPause={() => setPlaying(false)} onPlaying={() => setPlaying(true)} />
      </div>
    </main>
  );
}

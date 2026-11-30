import "server-only";
import { createHash } from "node:crypto";
import { getPlayerView, type PlayerView } from "./azuracast";
import { getDb } from "./db";
import { getEnv } from "./env";
import { loadSystemConfig } from "./system-config";

/**
 * Browsers won't play a plain http stream on a website served over https: the player stays silent.
 * When that would happen, the player is given an address on this website instead, and the stream is
 * passed through from AzuraCast (app/api/public/stream/[key]). Only what reaches a browser changes:
 * the Discord bot and the phone app keep AzuraCast's own addresses, which they can play.
 */

export const PASS_THROUGH_PATH = "/api/public/stream";

/** Stands for one stream address, so the address itself isn't needed in the request. */
export function passThroughKey(url: string): string {
  return createHash("sha256").update(url).digest("hex").slice(0, 16);
}

const isHttp = (url: string) => url.toLowerCase().startsWith("http://");

/** Whether this website is served over https, so an http stream won't play on it. */
export function siteIsHttps(): boolean {
  return getEnv().APP_URL.toLowerCase().startsWith("https://");
}

/**
 * The player view as a browser should get it. With pass-through on and the site on https, each http
 * stream becomes an address on this website. An http HLS stream is left out: its pieces would be
 * blocked too, and passing those through isn't done. If nothing would be left, the view is unchanged.
 */
export function forBrowser(view: PlayerView, passThrough: boolean): PlayerView {
  if (view.state !== "ok" || !passThrough || !siteIsHttps() || !view.streams.some((stream) => isHttp(stream.url))) return view;
  const streams = view.streams.flatMap((stream) => {
    if (!isHttp(stream.url)) return [stream];
    if (stream.format === "hls" || /\.m3u8(\?|$)/i.test(stream.url)) return [];
    return [{ url: `${PASS_THROUGH_PATH}/${passThroughKey(stream.url)}`, format: stream.format }];
  });
  return streams.length > 0 ? { ...view, streams } : view;
}

/** The player view for a page or a browser's request, with the station's pass-through setting applied. */
export async function getBrowserPlayerView(stationId: string, showListeners: boolean): Promise<PlayerView> {
  const [view, system] = await Promise.all([
    getPlayerView(stationId, showListeners).catch((): PlayerView => ({ state: "unavailable" })),
    getDb().then((db) => loadSystemConfig(db, stationId)),
  ]);
  return forBrowser(view, system.streaming.passThrough);
}

/** The http stream a pass-through address stands for, from the streams the station offers now. */
export function findPassThroughStream(view: PlayerView, key: string): string | null {
  if (view.state !== "ok" || !/^[0-9a-f]{16}$/.test(key)) return null;
  return view.streams.find((stream) => isHttp(stream.url) && stream.format !== "hls" && passThroughKey(stream.url) === key)?.url ?? null;
}

// Listeners being passed through right now, across every route in this process.
const shared = globalThis as typeof globalThis & { __auvyraPassThrough?: { listening: number; byAddress: Map<string, number> } };
const counter = () => (shared.__auvyraPassThrough ??= { listening: 0, byAddress: new Map() });

/** At most this many listeners at once are passed through, so a busy station can't swamp the server. */
export const MOST_PASS_THROUGH_LISTENERS = 500;
/** And this many from one address, which is enough for a household, so nobody can take every place. */
export const MOST_PER_ADDRESS = 4;

/** Takes a place for one listener, or says there's none left. The place is given back with `release`. */
export function takeListenerPlace(address: string): { release: () => void } | "full" | "too-many-here" {
  const state = counter();
  if (state.listening >= MOST_PASS_THROUGH_LISTENERS) return "full";
  const here = state.byAddress.get(address) ?? 0;
  if (here >= MOST_PER_ADDRESS) return "too-many-here";
  state.listening += 1;
  state.byAddress.set(address, here + 1);
  let released = false;
  return {
    release: () => {
      if (released) return;
      released = true;
      state.listening = Math.max(0, state.listening - 1);
      const left = (state.byAddress.get(address) ?? 1) - 1;
      if (left > 0) state.byAddress.set(address, left);
      else state.byAddress.delete(address);
    },
  };
}

export const listenersPassedThrough = () => counter().listening;

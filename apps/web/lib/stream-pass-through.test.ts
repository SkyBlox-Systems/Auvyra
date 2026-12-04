import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlayerView } from "./azuracast";

vi.mock("server-only", () => ({}));

const load = async (appUrl: string) => {
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", "mongodb://127.0.0.1:27017/unused");
  vi.stubEnv("ENCRYPTION_KEY", "34".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
  vi.stubEnv("APP_URL", appUrl);
  return import("./stream-pass-through");
};

const view = (streams: { url: string; format: string | null }[]): PlayerView => ({
  state: "ok",
  hasTrackInfo: true,
  isOnline: true,
  listeners: null,
  live: { isLive: false, streamerName: "", host: null },
  song: null,
  next: null,
  recent: [],
  streams,
});

const HTTP = "http://203.0.113.10:8000/radio.mp3";
const HTTPS = "https://azura.example.com/listen/radio/radio.mp3";

describe("passing an http stream through an https website", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("gives a browser this website's address for an http stream, and keeps https ones", async () => {
    const { forBrowser, passThroughKey } = await load("https://radio.example.com");
    const result = forBrowser(view([{ url: HTTP, format: "mp3" }, { url: HTTPS, format: "mp3" }]), true);
    expect(result.state === "ok" && result.streams).toEqual([
      { url: `/api/public/stream/${passThroughKey(HTTP)}`, format: "mp3" },
      { url: HTTPS, format: "mp3" },
    ]);
  });

  it("changes nothing when it's switched off, when the site isn't on https, or when nothing is http", async () => {
    const https = await load("https://radio.example.com");
    const streams = view([{ url: HTTP, format: "mp3" }]);
    expect(https.forBrowser(streams, false)).toBe(streams);
    expect(https.forBrowser(view([{ url: HTTPS, format: null }]), true).state === "ok").toBe(true);
    const http = await load("http://localhost:3000");
    expect(http.forBrowser(streams, true)).toBe(streams);
  });

  it("leaves out an http HLS stream, which can't be passed through, unless it's all there is", async () => {
    const { forBrowser, passThroughKey } = await load("https://radio.example.com");
    const both = forBrowser(view([{ url: "http://203.0.113.10/hls/radio/live.m3u8", format: "hls" }, { url: HTTP, format: "aac" }]), true);
    expect(both.state === "ok" && both.streams).toEqual([{ url: `/api/public/stream/${passThroughKey(HTTP)}`, format: "aac" }]);
    const onlyHls = view([{ url: "http://203.0.113.10/hls/radio/live.m3u8", format: "hls" }]);
    expect(forBrowser(onlyHls, true)).toBe(onlyHls);
  });

  it("only finds a stream the station offers now, by its key", async () => {
    const { findPassThroughStream, passThroughKey } = await load("https://radio.example.com");
    const offered = view([{ url: HTTP, format: "mp3" }, { url: HTTPS, format: "mp3" }]);
    expect(findPassThroughStream(offered, passThroughKey(HTTP))).toBe(HTTP);
    // An https stream plays directly, so it's never passed through.
    expect(findPassThroughStream(offered, passThroughKey(HTTPS))).toBeNull();
    expect(findPassThroughStream(offered, passThroughKey("http://169.254.169.254/latest/meta-data"))).toBeNull();
    expect(findPassThroughStream(offered, "../../etc/passwd")).toBeNull();
    expect(findPassThroughStream({ state: "unavailable" }, passThroughKey(HTTP))).toBeNull();
  });

  it("limits how many listen at once, in all and from one address, and gives places back once", async () => {
    const { takeListenerPlace, listenersPassedThrough, MOST_PER_ADDRESS } = await load("https://radio.example.com");
    const places = Array.from({ length: MOST_PER_ADDRESS }, () => takeListenerPlace("198.51.100.7"));
    expect(places.every((place) => typeof place === "object")).toBe(true);
    expect(takeListenerPlace("198.51.100.7")).toBe("too-many-here");
    expect(typeof takeListenerPlace("198.51.100.8")).toBe("object");
    const first = places[0] as { release: () => void };
    first.release();
    first.release();
    expect(listenersPassedThrough()).toBe(MOST_PER_ADDRESS);
    expect(typeof takeListenerPlace("198.51.100.7")).toBe("object");
  });

  it("has no per-address limit when every visitor shares one address", async () => {
    const { takeListenerPlace, MOST_PER_ADDRESS } = await load("https://radio.example.com");
    const places = Array.from({ length: MOST_PER_ADDRESS * 3 }, () => takeListenerPlace("direct"));
    expect(places.every((place) => typeof place === "object")).toBe(true);
  });

  it("gives the place back when a listener stops taking the audio", async () => {
    const { listenerBody, listenersPassedThrough, takeListenerPlace } = await load("https://radio.example.com");
    const place = takeListenerPlace("198.51.100.9");
    if (typeof place !== "object") throw new Error("no place");
    const before = listenersPassedThrough();
    // A stream that never ends, read by nobody.
    const source = new ReadableStream<Uint8Array>({ pull: (controller) => controller.enqueue(new Uint8Array(1024)) });
    const body = listenerBody(source, place, new AbortController().signal, 50);
    const reader = body.getReader();
    await reader.read();
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(listenersPassedThrough()).toBe(before - 1);
    await expect(reader.read()).rejects.toThrow("stopped taking");
  });
});

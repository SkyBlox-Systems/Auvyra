import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  AzuraCastClient,
  AzuraCastError,
  computeProgress,
  getStreamOptions,
  guardedGet,
  guardedPost,
  guardedStream,
  isAddressAllowed,
  parseBaseUrl,
  type AzuraStation,
} from "./index";

const listeners = { total: 12, unique: 10, current: 12 };
const song = {
  id: "abc",
  text: "Artist - Title",
  artist: "Artist",
  title: "Title",
  album: "",
  genre: null,
  isrc: null,
  lyrics: null,
  art: "https://radio.example/art.jpg",
  custom_fields: [],
};
const station = {
  id: 1,
  name: "Test FM",
  shortcode: "test_fm",
  description: "",
  frontend: "icecast",
  backend: "liquidsoap",
  timezone: "UTC",
  listen_url: "https://radio.example/listen/test_fm/radio.mp3",
  url: null,
  public_player_url: "https://radio.example/public/test_fm",
  playlist_pls_url: "x",
  playlist_m3u_url: "x",
  is_public: true,
  requests_enabled: false,
  mounts: [
    { id: 1, name: "128kbps", url: "https://radio.example/low.mp3", bitrate: 128, format: "mp3", listeners, path: "/low.mp3", is_default: false },
    { id: 2, name: "320kbps", url: "https://radio.example/high.mp3", bitrate: 320, format: "mp3", listeners, path: "/high.mp3", is_default: true },
  ],
  remotes: [],
  hls_enabled: false,
  hls_is_default: false,
  hls_url: null,
  hls_listeners: 0,
};
const nowPlaying = {
  station,
  listeners,
  live: { is_live: true, streamer_name: "DJ Ana", broadcast_start: 1700000000, art: null },
  now_playing: {
    sh_id: 1, played_at: 1700000000, duration: 200, playlist: "Default", playlist_chain: null,
    playlist_source: "playlists", streamer: "", is_request: false, song, elapsed: 10, remaining: 190,
  },
  playing_next: null,
  song_history: [],
  is_online: true,
  cache: "hit",
};

type Handler = (request: IncomingMessage) => { status?: number; body?: unknown; headers?: Record<string, string> };

let server: Server;
let baseUrl: string;
let handler: Handler;
let lastRequest: IncomingMessage | undefined;

beforeAll(async () => {
  server = createServer((request, response) => {
    lastRequest = request;
    const { status = 200, body = {}, headers = {} } = handler(request);
    response.writeHead(status, { "Content-Type": "application/json", ...headers });
    response.end(typeof body === "string" ? body : JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));
afterEach(() => {
  lastRequest = undefined;
});

const client = (apiKey?: string) => new AzuraCastClient({ baseUrl, apiKey, allowPrivateNetworks: true, timeoutMs: 500 });

describe("AzuraCastClient", () => {
  it("parses typed now-playing data", async () => {
    handler = () => ({ body: nowPlaying });
    const data = await client().getNowPlaying("test_fm");
    expect(lastRequest?.url).toBe("/api/nowplaying/test_fm");
    expect(data.live.streamer_name).toBe("DJ Ana");
    expect(data.now_playing?.song.title).toBe("Title");
    expect(data.listeners.total).toBe(12);
  });

  it("reports a healthy connection with a valid key", async () => {
    handler = (request) => {
      if (request.url === "/api/status") return { body: { online: true, timestamp: 1 } };
      if (request.url === "/api/stations") return { body: [station] };
      return { body: { name: "Admin" } };
    };
    const report = await client("my-key").testConnection();
    expect(report.apiKey).toBe("valid");
    expect(report.stations.map((item) => item.shortcode)).toEqual(["test_fm"]);
    expect(lastRequest?.headers.authorization).toBe("Bearer my-key");
    expect(lastRequest?.headers["x-api-key"]).toBe("my-key");
  });

  it("still lists stations when the key is rejected", async () => {
    handler = (request) => {
      if (request.url === "/api/status") return { body: { online: true, timestamp: 1 } };
      if (request.url === "/api/stations") return { body: [station] };
      return { status: 403, body: { message: "denied" } };
    };
    expect((await client("bad").testConnection()).apiKey).toBe("invalid");
  });

  it("sends no credentials when no key is configured", async () => {
    handler = () => ({ body: { online: true, timestamp: 1 } });
    await client().getStatus();
    expect(lastRequest?.headers.authorization).toBeUndefined();
    expect(lastRequest?.headers["x-api-key"]).toBeUndefined();
  });

  it("falls back to public history when the key lacks permission", async () => {
    handler = (request) =>
      request.url?.endsWith("/history")
        ? { status: 403 }
        : { body: { ...nowPlaying, song_history: [nowPlaying.now_playing] } };
    expect(await client("limited").getRecentSongs("test_fm")).toHaveLength(1);
  });

  it("rejects a non-AzuraCast response", async () => {
    handler = () => ({ body: "<html>nope</html>" });
    await expect(client().getStatus()).rejects.toMatchObject({ code: "bad_response" });
    handler = () => ({ body: { hello: "world" } });
    await expect(client().getStatus()).rejects.toMatchObject({ code: "bad_response" });
  });

  it("maps HTTP errors to safe codes", async () => {
    handler = () => ({ status: 404 });
    await expect(client().getStation(9)).rejects.toMatchObject({ code: "not_found" });
    handler = () => ({ status: 500 });
    await expect(client().getStation(9)).rejects.toMatchObject({ code: "server_error" });
  });

  it("reports rate limiting as its own error", async () => {
    handler = () => ({ status: 429 });
    await expect(client().getStatus()).rejects.toMatchObject({ code: "rate_limited", status: 429 });
  });

  it("sends management calls with the right method and path", async () => {
    const seen: string[] = [];
    handler = (request) => {
      seen.push(`${request.method} ${request.url}`);
      return { body: { success: true } };
    };
    const api = client("my-key");
    await api.togglePlaylist("7", 3);
    await api.removeFromQueue("7", 9);
    await api.restartStation("7");
    await api.controlBackend("7", "skip");
    await api.removeRequest("7", 4);
    await api.clearRequests("7");
    expect(seen).toEqual([
      "PUT /api/station/7/playlist/3/toggle",
      "DELETE /api/station/7/queue/9",
      "POST /api/station/7/restart",
      "POST /api/station/7/backend/skip",
      "DELETE /api/station/7/reports/requests/4",
      "POST /api/station/7/reports/requests/clear",
    ]);
  });

  it("parses playlists, and tolerates undocumented queue and request fields", async () => {
    handler = (request) => {
      if (request.url?.endsWith("/playlists")) {
        return { body: [{ id: 1, name: "Default", type: "default", source: "songs", order: "shuffle", is_enabled: true, weight: 3, num_songs: 12, total_length: 3600 }] };
      }
      if (request.url?.endsWith("/queue")) return { body: [{ id: 5, song, is_request: true, surprise: "ignored" }] };
      return { body: [{ id: 8, timestamp: 100, track: { text: "A - B" } }] };
    };
    expect((await client("k").listPlaylists(7))[0]).toMatchObject({ name: "Default", num_songs: 12 });
    expect((await client("k").getQueue(7))[0]).toMatchObject({ id: 5, is_request: true });
    expect((await client("k").getRequests(7))[0]).toMatchObject({ id: 8 });
  });

  it("reads the queue as a real AzuraCast server sends it, with the ID only in its link", async () => {
    // The shape a real 0.24 server returned, field for field.
    const item = {
      cued_at: 1793737300, played_at: 1793737648, duration: 214, playlist: "default", playlist_chain: null, playlist_source: "playlist",
      is_request: false, song: { ...song, custom_fields: [] }, sent_to_autodj: true, is_played: false, autodj_custom_uri: null,
      log: ["Queued"], links: { self: "https://radio.example/api/station/7/queue/1370" },
    };
    handler = (request) => (request.url?.endsWith("/queue") ? { body: [item] } : { body: [{ timestamp: 100, links: { delete: "https://radio.example/api/station/7/reports/requests/12", other: 4 } }] });
    const [queued] = await client("k").getQueue(7);
    expect(queued).toMatchObject({ id: 1370, sent_to_autodj: true, song: { title: "Title" } });
    expect(queued).not.toHaveProperty("links");
    expect((await client("k").getRequests(7))[0]).toMatchObject({ id: 12 });

    handler = () => ({ body: [{ cued_at: 1, song }] });
    await expect(client("k").getQueue(7)).rejects.toMatchObject({ code: "bad_response" });
  });

  it("reads connected listeners, with or without a location, and never keeps their IP address", async () => {
    handler = () => ({
      body: [
        { ip: "203.0.113.9", user_agent: "Mozilla/5.0", connected_time: 120, device: { is_browser: true, is_mobile: false, is_bot: false, client: "Chrome 140", browser_family: "Chrome", os_family: "Windows" }, location: { city: "Leeds", region: "England", country: "GB", description: "Leeds, England, GB", lat: 53.8, lon: -1.55 } },
        { ip: "203.0.113.10", user_agent: "VLC/3.0", connected_time: 5, location: { description: "Unknown" } },
      ],
    });
    const listeners = await client("k").listListeners(7);
    expect(listeners[0]).toMatchObject({ device: { is_mobile: false, os_family: "Windows" }, location: { country: "GB", lat: 53.8 } });
    expect(listeners[1]).toMatchObject({ user_agent: "VLC/3.0", location: { description: "Unknown" } });
    expect(listeners[1]?.location?.country).toBeUndefined();
    expect(JSON.stringify(listeners)).not.toContain("203.0.113");
  });

  it("makes and removes DJ accounts, and reads how DJs connect from whichever API the key may use", async () => {
    const seen: string[] = [];
    handler = (request) => {
      seen.push(`${request.method} ${request.url}`);
      if (request.url?.endsWith("/profile/edit")) return { status: 403, body: { code: 403 } };
      if (request.url?.includes("/api/admin/station/")) return { body: { enable_streamers: true, backend_config: { dj_port: 8005, dj_mount_point: "/" } } };
      if (request.method === "POST") return { body: { id: 4, streamer_username: "auvyra-sam", streamer_password: "", display_name: "Sam", is_active: true } };
      if (request.method === "DELETE") return { body: { success: true } };
      return { body: [{ id: 4, streamer_username: "auvyra-sam", streamer_password: "", display_name: "Sam", is_active: true }] };
    };
    expect(await client("k").createStreamer(7, { username: "auvyra-sam", password: "secret-pass", displayName: "Sam" })).toMatchObject({ id: 4, streamer_username: "auvyra-sam" });
    expect(await client("k").listStreamers(7)).toHaveLength(1);
    await client("k").deleteStreamer(7, 4);
    expect(await client("k").getLiveSetup(7)).toMatchObject({ enable_streamers: true, backend_config: { dj_port: 8005 } });
    expect(seen).toEqual(["POST /api/station/7/streamers", "GET /api/station/7/streamers", "DELETE /api/station/7/streamer/4", "GET /api/station/7/profile/edit", "GET /api/admin/station/7"]);
  });

  it("times out instead of hanging", async () => {
    const hanging = createServer(() => undefined);
    await new Promise<void>((resolve) => hanging.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(hanging.address() as AddressInfo).port}`;
    const slow = new AzuraCastClient({ baseUrl: url, allowPrivateNetworks: true, timeoutMs: 100 });
    await expect(slow.getStatus()).rejects.toMatchObject({ code: "timeout" });
    hanging.closeAllConnections();
    await new Promise((resolve) => hanging.close(resolve));
  });

  it("refuses to forward the API key on a cross-host redirect", async () => {
    handler = () => ({ status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } });
    await expect(client("secret").getStatus()).rejects.toMatchObject({ code: "blocked_url" });
  });

  it("follows a same-host redirect", async () => {
    handler = (request) =>
      request.url === "/api/status"
        ? { status: 301, headers: { location: "/moved/api/status" } }
        : { body: { online: true, timestamp: 1 } };
    expect((await client().getStatus()).online).toBe(true);
  });
});

describe("SSRF protection", () => {
  it.each([
    "http://127.0.0.1/",
    "http://10.0.0.5/",
    "http://172.16.0.1/",
    "http://192.168.1.1/",
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[::ffff:7f00:1]/",
    "http://2130706433/",
    "http://0x7f.0.0.1/",
    "http://169.254.169.254/latest/meta-data",
  ])("blocks %s by default", async (url) => {
    const attempt = async () => new AzuraCastClient({ baseUrl: url, timeoutMs: 1000 }).getStatus();
    await expect(attempt()).rejects.toMatchObject({ code: "blocked_url" });
  });

  it("blocks a hostname that resolves to loopback at connection time", async () => {
    const guarded = new AzuraCastClient({ baseUrl: `http://localhost:${new URL(baseUrl).port}`, timeoutMs: 1000 });
    await expect(guarded.getStatus()).rejects.toMatchObject({ code: "blocked_url" });
  });

  it("keeps cloud metadata blocked even when private networks are allowed", () => {
    expect(isAddressAllowed("192.168.1.10", { allowPrivateNetworks: true })).toBe(true);
    expect(isAddressAllowed("169.254.169.254", { allowPrivateNetworks: true })).toBe(false);
    expect(isAddressAllowed("::ffff:169.254.169.254", { allowPrivateNetworks: true })).toBe(false);
    expect(isAddressAllowed("64:ff9b::a9fe:a9fe", { allowPrivateNetworks: true })).toBe(false);
    // Azure's WireServer, and IPv4 hidden in the old IPv4-compatible and 6to4 forms.
    expect(isAddressAllowed("168.63.129.16", { allowPrivateNetworks: true })).toBe(false);
    expect(isAddressAllowed("::169.254.169.254", { allowPrivateNetworks: true })).toBe(false);
    expect(isAddressAllowed("2002:a9fe:a9fe::1", { allowPrivateNetworks: true })).toBe(false);
    expect(isAddressAllowed("2002:7f00:1::", {})).toBe(false);
    expect(isAddressAllowed("2002:cb00:7109::1", {})).toBe(true);
  });

  it("allows public addresses", () => {
    expect(isAddressAllowed("93.184.216.34")).toBe(true);
    expect(isAddressAllowed("2606:2800:220:1::1")).toBe(true);
  });

  it("rejects bad schemes and embedded credentials, and normalizes the rest", () => {
    expect(() => parseBaseUrl("file:///etc/passwd")).toThrow(AzuraCastError);
    expect(() => parseBaseUrl("https://user:pass@radio.example.com")).toThrow(/credentials/);
    expect(() => parseBaseUrl("not a url")).toThrow(/full URL/);
    expect(parseBaseUrl("https://radio.example.com/api/?x=1#y").href).toBe("https://radio.example.com/");
  });
});

describe("guardedPost", () => {
  let hookServer: Server;
  let hookPort = 0;
  let hits = 0;

  beforeAll(async () => {
    hookServer = createServer((request, response) => {
      hits += 1;
      if (request.url === "/moved") {
        response.writeHead(302, { Location: "/hook" });
        response.end();
        return;
      }
      response.writeHead(204);
      response.end();
    });
    await new Promise<void>((resolve) => hookServer.listen(0, "127.0.0.1", resolve));
    hookPort = (hookServer.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => hookServer.close(() => resolve()));
  });

  afterEach(() => {
    hits = 0;
  });

  it.each(["127.0.0.1", "[::ffff:127.0.0.1]", "2130706433", "0x7f.0.0.1"])("never connects to the literal address %s by default", async (host) => {
    await expect(guardedPost(`http://${host}:${hookPort}/hook`, { test: true }, { timeoutMs: 1000 })).rejects.toMatchObject({ code: "blocked_url" });
    expect(hits).toBe(0);
  });

  it("never connects to a hostname that resolves to loopback by default", async () => {
    await expect(guardedPost(`http://localhost:${hookPort}/hook`, { test: true }, { timeoutMs: 1000 })).rejects.toMatchObject({ code: "blocked_url" });
    expect(hits).toBe(0);
  });

  it("keeps cloud metadata out of reach, even with private networks allowed", async () => {
    await expect(guardedPost("http://169.254.169.254/latest/meta-data", {}, { allowPrivateNetworks: true, timeoutMs: 1000 })).rejects.toMatchObject({ code: "blocked_url" });
  });

  it("refuses other schemes and embedded credentials", async () => {
    await expect(guardedPost("file:///etc/passwd", {})).rejects.toMatchObject({ code: "blocked_url" });
    await expect(guardedPost(`http://user:pass@127.0.0.1:${hookPort}/hook`, {}, { allowPrivateNetworks: true })).rejects.toMatchObject({ code: "blocked_url" });
    expect(hits).toBe(0);
  });

  it("posts to a private address when that is allowed, and never follows a redirect", async () => {
    await expect(guardedPost(`http://127.0.0.1:${hookPort}/hook`, { test: true }, { allowPrivateNetworks: true })).resolves.toBe(204);
    expect(hits).toBe(1);
    await expect(guardedPost(`http://127.0.0.1:${hookPort}/moved`, { test: true }, { allowPrivateNetworks: true })).rejects.toThrow();
    expect(hits).toBe(2);
  });
});

describe("guardedStream", () => {
  let server: Server;
  let port: number;
  const open = new Set<import("node:http").ServerResponse>();

  beforeAll(async () => {
    server = createServer((request, response) => {
      if (request.url === "/moved") return void response.writeHead(302, { Location: "/radio.mp3" }).end();
      if (request.url === "/to-metadata") return void response.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data" }).end();
      if (request.url === "/silent") return; // never answers
      response.writeHead(200, { "Content-Type": "audio/mpeg" });
      response.write(Buffer.from("ID3 first chunk"));
      open.add(response); // and keeps going, like a live stream
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    for (const response of open) response.destroy();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("passes a live stream on as it arrives, through a redirect, until it's stopped", async () => {
    const stop = new AbortController();
    const stream = await guardedStream(`http://127.0.0.1:${port}/moved`, { allowPrivateNetworks: true, signal: stop.signal });
    expect(stream).toMatchObject({ status: 200, contentType: "audio/mpeg" });
    const reader = stream.body.getReader();
    expect(Buffer.from((await reader.read()).value!).toString()).toBe("ID3 first chunk");
    stop.abort();
    await expect(reader.read()).rejects.toThrow();
  });

  it("is held to the same address rules as everything else, redirects included", async () => {
    const signal = new AbortController().signal;
    await expect(guardedStream(`http://127.0.0.1:${port}/radio.mp3`, { signal })).rejects.toMatchObject({ code: "blocked_url" });
    await expect(guardedStream(`http://127.0.0.1:${port}/to-metadata`, { allowPrivateNetworks: true, signal })).rejects.toMatchObject({ code: "blocked_url" });
  });

  it("gives up on a stream that never answers", async () => {
    await expect(guardedStream(`http://127.0.0.1:${port}/silent`, { allowPrivateNetworks: true, signal: new AbortController().signal, connectTimeoutMs: 200 })).rejects.toThrow();
  });
});

describe("stream helpers", () => {
  it("offers the default mount first", () => {
    expect(getStreamOptions(station as unknown as AzuraStation).map((option) => option.url)).toEqual([
      "https://radio.example/high.mp3",
      "https://radio.example/low.mp3",
    ]);
  });

  it("derives progress from played_at and clamps it", () => {
    const track = { played_at: 1000, duration: 200 };
    expect(computeProgress(track, 1050)).toMatchObject({ elapsed: 50, remaining: 150, fraction: 0.25 });
    expect(computeProgress(track, 2000)).toMatchObject({ elapsed: 200, remaining: 0 });
    expect(computeProgress(track, 900).elapsed).toBe(0);
    expect(computeProgress({ played_at: 1000, duration: 0 }, 1000).fraction).toBe(0);
  });
});

describe("guardedGet", () => {
  let server: Server;
  let port = 0;

  beforeAll(async () => {
    server = createServer((request, response) => {
      if (request.url === "/moved") {
        response.writeHead(302, { Location: "/file" });
        return response.end();
      }
      if (request.url === "/to-metadata") {
        response.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data" });
        return response.end();
      }
      if (request.url === "/big") {
        response.writeHead(200, { "Content-Type": "application/octet-stream" });
        return response.end(Buffer.alloc(2048));
      }
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end('{"ok":true}');
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("never reaches a private address by default", async () => {
    await expect(guardedGet(`http://127.0.0.1:${port}/file`, { timeoutMs: 1000 })).rejects.toMatchObject({ code: "blocked_url" });
    await expect(guardedGet(`http://localhost:${port}/file`, { timeoutMs: 1000 })).rejects.toMatchObject({ code: "blocked_url" });
  });

  it("follows redirects, checking each one like the first", async () => {
    const download = await guardedGet(`http://127.0.0.1:${port}/moved`, { allowPrivateNetworks: true });
    expect(download.status).toBe(200);
    expect(download.url).toBe(`http://127.0.0.1:${port}/file`);
    expect(Buffer.from(download.bytes).toString()).toBe('{"ok":true}');
    await expect(guardedGet(`http://127.0.0.1:${port}/to-metadata`, { allowPrivateNetworks: true })).rejects.toMatchObject({ code: "blocked_url" });
  });

  it("stops reading past the size it was given", async () => {
    await expect(guardedGet(`http://127.0.0.1:${port}/big`, { allowPrivateNetworks: true, maxBytes: 1024 })).rejects.toThrow("too large");
    expect((await guardedGet(`http://127.0.0.1:${port}/big`, { allowPrivateNetworks: true, maxBytes: 4096 })).bytes.byteLength).toBe(2048);
  });
});

import { Agent, fetch as undiciFetch } from "undici";
import type { z } from "zod";
import { AzuraCastError } from "./errors";
import {
  broadcastListSchema,
  nowPlayingSchema,
  playlistSchema,
  queueItemSchema,
  podcastEpisodeSchema,
  podcastSchema,
  requestableSongSchema,
  requestItemSchema,
  listenerSchema,
  liveSetupSchema,
  streamerSchema,
  type Broadcast,
  type LiveSetup,
  type Streamer,
  type AzuraListener,
  serviceStatusSchema,
  songHistorySchema,
  stationSchema,
  systemStatusSchema,
  type AzuraStation,
  type NowPlaying,
  type Playlist,
  type QueueItem,
  type Podcast,
  type PodcastEpisode,
  type RequestableSong,
  type RequestItem,
  type ServiceStatus,
  type SongHistoryEntry,
  type SystemStatus,
} from "./schemas";
import { createGuardedLookup, parseBaseUrl, parseTargetUrl, type UrlGuardOptions } from "./url-guard";

const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 3;

export interface AzuraCastClientOptions extends UrlGuardOptions {
  baseUrl: string;
  /** Server-side only. Never pass this to browser code. */
  apiKey?: string | null;
  timeoutMs?: number;
}

export const BACKEND_ACTIONS = ["skip", "disconnect", "start", "stop", "reload", "restart"] as const;
export type BackendAction = (typeof BACKEND_ACTIONS)[number];

export interface ConnectionReport {
  status: SystemStatus;
  stations: AzuraStation[];
  apiKey: "valid" | "invalid" | "not_provided";
}

/** Clients are short-lived, so connection pools are shared per guard policy. */
const dispatchers = new Map<boolean, Agent>();

/**
 * Posts JSON to an administrator-supplied address, such as a webhook, with the same
 * private-network guard as AzuraCast requests. Redirects are refused, so a reply cannot
 * point the request somewhere the guard would not have allowed. Returns the status.
 */
export async function guardedPost(url: string, body: unknown, options: UrlGuardOptions & { timeoutMs?: number } = {}): Promise<number> {
  // The guarded lookup never runs for an address written as an IP, so the address is checked first.
  const target = parseTargetUrl(url, options);
  try {
    const response = await undiciFetch(target.href, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "Auvyra" },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
      dispatcher: dispatcherFor(options.allowPrivateNetworks === true),
    });
    await response.body?.cancel().catch(() => undefined);
    return response.status;
  } catch (error) {
    // undici wraps connection failures, including those raised by the guarded lookup.
    const cause = (error as { cause?: unknown }).cause;
    throw cause instanceof AzuraCastError ? cause : error;
  }
}

export interface GuardedStream {
  status: number;
  contentType: string;
  body: ReadableStream<Uint8Array>;
}

/**
 * Opens a live stream from the station's AzuraCast, to pass on to a listener. Each redirect is checked
 * like the first address. `connectTimeoutMs` only covers getting an answer: once it's playing, the
 * stream runs until `signal` stops it, which is when the listener goes.
 */
export async function guardedStream(url: string, options: UrlGuardOptions & { signal: AbortSignal; connectTimeoutMs?: number }): Promise<GuardedStream> {
  let target = parseTargetUrl(url, options);
  const control = new AbortController();
  const stop = () => control.abort(options.signal.reason);
  if (options.signal.aborted) stop();
  options.signal.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(() => control.abort(new AzuraCastError("timeout", "The stream didn't answer in time.")), options.connectTimeoutMs ?? 10_000);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      let response: Awaited<ReturnType<typeof undiciFetch>>;
      try {
        response = await undiciFetch(target.href, {
          // No Icy-MetaData: the song titles come from AzuraCast's API, so the audio stays plain.
          headers: { "User-Agent": "Auvyra", Accept: "audio/*, */*" },
          redirect: "manual",
          signal: control.signal,
          dispatcher: dispatcherFor(options.allowPrivateNetworks === true),
        });
      } catch (error) {
        const cause = (error as { cause?: unknown }).cause;
        throw cause instanceof AzuraCastError ? cause : error;
      }
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel().catch(() => undefined);
        target = parseTargetUrl(new URL(location, target).href, options);
        continue;
      }
      if (!response.body) throw new AzuraCastError("bad_response", "The stream sent nothing.");
      return { status: response.status, contentType: response.headers.get("content-type") ?? "", body: response.body as ReadableStream<Uint8Array> };
    }
    throw new AzuraCastError("blocked_url", "The stream redirected too many times.");
  } finally {
    clearTimeout(timer);
  }
}

export interface GuardedDownload {
  status: number;
  contentType: string;
  /** The address finally answered from, after any redirects. */
  url: string;
  bytes: Uint8Array;
}

/**
 * Downloads from another server, such as an old website a station is moving from. Each redirect is
 * checked like the first address, so one can't lead to a private network, and the body is cut off
 * past `maxBytes` rather than read in full.
 */
export async function guardedGet(url: string, options: UrlGuardOptions & { timeoutMs?: number; maxBytes?: number; accept?: string } = {}): Promise<GuardedDownload> {
  const maxBytes = options.maxBytes ?? 10 * 1024 * 1024;
  let target = parseTargetUrl(url, options);
  for (let hop = 0; hop < 4; hop += 1) {
    let response: Awaited<ReturnType<typeof undiciFetch>>;
    try {
      response = await undiciFetch(target.href, {
        headers: { "User-Agent": "Auvyra importer", Accept: options.accept ?? "*/*" },
        redirect: "manual",
        signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
        dispatcher: dispatcherFor(options.allowPrivateNetworks === true),
      });
    } catch (error) {
      const cause = (error as { cause?: unknown }).cause;
      throw cause instanceof AzuraCastError ? cause : error;
    }
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel().catch(() => undefined);
      target = parseTargetUrl(new URL(location, target).href, options);
      continue;
    }
    if (Number(response.headers.get("content-length") ?? 0) > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      throw new AzuraCastError("bad_response", "That file is too large.");
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body ?? []) {
      size += chunk.byteLength;
      if (size > maxBytes) throw new AzuraCastError("bad_response", "That file is too large.");
      chunks.push(chunk);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { status: response.status, contentType: response.headers.get("content-type") ?? "", url: target.href, bytes };
  }
  throw new AzuraCastError("blocked_url", "That address redirected too many times.");
}

function dispatcherFor(allowPrivateNetworks: boolean): Agent {
  let dispatcher = dispatchers.get(allowPrivateNetworks);
  if (!dispatcher) {
    dispatcher = new Agent({ connect: { lookup: createGuardedLookup({ allowPrivateNetworks }) } });
    dispatchers.set(allowPrivateNetworks, dispatcher);
  }
  return dispatcher;
}

export class AzuraCastClient {
  private readonly baseUrl: URL;
  private readonly apiKey: string | null;
  private readonly timeoutMs: number;
  private readonly dispatcher: Agent;

  constructor(options: AzuraCastClientOptions) {
    const allowPrivateNetworks = options.allowPrivateNetworks ?? false;
    this.baseUrl = parseBaseUrl(options.baseUrl, { allowPrivateNetworks });
    this.apiKey = options.apiKey || null;
    this.timeoutMs = options.timeoutMs ?? 8000;
    this.dispatcher = dispatcherFor(allowPrivateNetworks);
  }

  /** Public. Confirms the host really is an AzuraCast API. */
  async getStatus(): Promise<SystemStatus> {
    return this.get("/api/status", systemStatusSchema);
  }

  /** Public. Returns every public station on the installation. */
  async listStations(): Promise<AzuraStation[]> {
    return this.get("/api/stations", stationSchema.array());
  }

  /** Public. `station` is a numeric ID or a shortcode. */
  async getStation(station: number | string): Promise<AzuraStation> {
    return this.get(`/api/station/${encodeURIComponent(station)}`, stationSchema);
  }

  /** Public. Metadata only: this is not a stream URL. */
  async getNowPlaying(station: number | string): Promise<NowPlaying> {
    return this.get(`/api/nowplaying/${encodeURIComponent(station)}`, nowPlayingSchema);
  }

  /** Requires an API key with reporting permission on the station. */
  async getHistory(station: number | string): Promise<SongHistoryEntry[]> {
    return this.get(`/api/station/${encodeURIComponent(station)}/history`, songHistorySchema.array());
  }

  /** Falls back to the short public history embedded in now-playing data. */
  async getRecentSongs(station: number | string): Promise<SongHistoryEntry[]> {
    if (this.apiKey) {
      try {
        return await this.getHistory(station);
      } catch (error) {
        if (!(error instanceof AzuraCastError) || error.code !== "unauthorized") throw error;
      }
    }
    return (await this.getNowPlaying(station)).song_history;
  }

  /** Public. Empty when the station has no podcasts. */
  async listPodcasts(station: number | string): Promise<Podcast[]> {
    return this.get(`/api/station/${encodeURIComponent(station)}/public/podcasts`, podcastSchema.array());
  }

  async listPodcastEpisodes(station: number | string, podcastId: string): Promise<PodcastEpisode[]> {
    return this.get(`/api/station/${encodeURIComponent(station)}/public/podcast/${encodeURIComponent(podcastId)}/episodes`, podcastEpisodeSchema.array());
  }

  /** Public, when the station allows requests. */
  async listRequestableSongs(station: number | string): Promise<RequestableSong[]> {
    return this.get(`/api/station/${encodeURIComponent(station)}/requests`, requestableSongSchema.array());
  }

  /** AzuraCast may refuse this, and its reason is in the error's `detail`. */
  async requestSong(station: number | string, requestId: string): Promise<void> {
    await this.request(`/api/station/${encodeURIComponent(station)}/request/${encodeURIComponent(requestId)}`, "POST");
  }

  /* The calls below change or read station internals, and need a key with permission. */

  async getServiceStatus(station: number | string): Promise<ServiceStatus> {
    return this.get(`/api/station/${encodeURIComponent(station)}/status`, serviceStatusSchema);
  }

  async listPlaylists(station: number | string): Promise<Playlist[]> {
    return this.get(`/api/station/${encodeURIComponent(station)}/playlists`, playlistSchema.array());
  }

  async togglePlaylist(station: number | string, playlistId: number): Promise<void> {
    await this.request(`/api/station/${encodeURIComponent(station)}/playlist/${playlistId}/toggle`, "PUT");
  }

  async getQueue(station: number | string): Promise<QueueItem[]> {
    return this.get(`/api/station/${encodeURIComponent(station)}/queue`, queueItemSchema.array());
  }

  async removeFromQueue(station: number | string, itemId: number): Promise<void> {
    await this.request(`/api/station/${encodeURIComponent(station)}/queue/${itemId}`, "DELETE");
  }

  async restartStation(station: number | string): Promise<void> {
    await this.request(`/api/station/${encodeURIComponent(station)}/restart`, "POST");
  }

  async controlBackend(station: number | string, action: BackendAction): Promise<void> {
    await this.request(`/api/station/${encodeURIComponent(station)}/backend/${action}`, "POST");
  }

  async getRequests(station: number | string): Promise<RequestItem[]> {
    return this.get(`/api/station/${encodeURIComponent(station)}/reports/requests`, requestItemSchema.array());
  }

  /** Everyone connected right now. Their IP addresses are dropped as the reply is read. */
  async listListeners(station: number | string): Promise<AzuraListener[]> {
    return this.get(`/api/station/${encodeURIComponent(station)}/listeners`, listenerSchema.array());
  }

  async listStreamers(station: number | string): Promise<Streamer[]> {
    return this.get(`/api/station/${encodeURIComponent(station)}/streamers`, streamerSchema.array());
  }

  /** Makes a DJ account. The password is sent once and can never be read back. */
  async createStreamer(station: number | string, streamer: { username: string; password: string; displayName: string; comments?: string }): Promise<Streamer> {
    const text = await this.request(`/api/station/${encodeURIComponent(station)}/streamers`, "POST", {
      streamer_username: streamer.username,
      streamer_password: streamer.password,
      display_name: streamer.displayName,
      comments: streamer.comments ?? "",
      is_active: true,
      enforce_schedule: false,
    });
    return this.parse(text, streamerSchema);
  }

  async deleteStreamer(station: number | string, streamerId: number): Promise<void> {
    await this.request(`/api/station/${encodeURIComponent(station)}/streamer/${streamerId}`, "DELETE");
  }

  /** The station's live broadcasts, newest first: at most `count`. Needs a key that may manage streamers. */
  async listBroadcasts(station: number | string, count = 200): Promise<Broadcast[]> {
    return this.get(`/api/station/${encodeURIComponent(station)}/streamers/broadcasts?per_page=${count}&page=1`, broadcastListSchema);
  }

  /**
   * A broadcast's recording, as a stream to pass on. `range` is a listener's Range header, so they can
   * skip through it. Redirects follow the same rules as every other request, so the key can't leak.
   */
  async openRecording(
    station: number | string,
    streamerId: number,
    broadcastId: number,
    options: { range?: string | null; signal: AbortSignal },
  ): Promise<{ status: number; contentType: string; contentLength: string | null; contentRange: string | null; acceptRanges: string | null; body: ReadableStream<Uint8Array> }> {
    let url = new URL(
      `${this.baseUrl.pathname.replace(/\/$/, "")}/api/station/${encodeURIComponent(station)}/streamer/${streamerId}/broadcast/${broadcastId}/download`,
      this.baseUrl,
    );
    const control = new AbortController();
    const stop = () => control.abort(options.signal.reason);
    if (options.signal.aborted) stop();
    options.signal.addEventListener("abort", stop, { once: true });
    const timer = setTimeout(() => control.abort(new AzuraCastError("timeout", "AzuraCast took too long to answer.")), Math.max(this.timeoutMs, 15_000));
    try {
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        let response: Awaited<ReturnType<typeof undiciFetch>>;
        try {
          response = await undiciFetch(url, {
            dispatcher: this.dispatcher,
            redirect: "manual",
            signal: control.signal,
            headers: {
              "User-Agent": "Auvyra",
              ...(options.range && /^bytes=\d*-\d*$/.test(options.range) ? { Range: options.range } : {}),
              ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}`, "X-API-Key": this.apiKey } : {}),
            },
          });
        } catch (error) {
          throw toNetworkError(error);
        }
        const location = response.headers.get("location");
        if (response.status >= 300 && response.status < 400 && location) {
          await response.body?.cancel();
          url = this.nextHop(url, location);
          continue;
        }
        if (response.status !== 200 && response.status !== 206) {
          await response.body?.cancel().catch(() => undefined);
          if (response.status === 401 || response.status === 403) throw new AzuraCastError("unauthorized", "AzuraCast rejected the API key.", response.status);
          if (response.status === 404) throw new AzuraCastError("not_found", "AzuraCast could not find that recording.", 404);
          throw new AzuraCastError("server_error", `AzuraCast responded with HTTP ${response.status}.`, response.status);
        }
        if (!response.body) throw new AzuraCastError("bad_response", "AzuraCast sent an empty recording.");
        return {
          status: response.status,
          contentType: response.headers.get("content-type") ?? "",
          contentLength: response.headers.get("content-length"),
          contentRange: response.headers.get("content-range"),
          acceptRanges: response.headers.get("accept-ranges"),
          body: response.body as ReadableStream<Uint8Array>,
        };
      }
      throw new AzuraCastError("bad_response", "AzuraCast redirected too many times.");
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Whether DJs may connect, and on which port. A key for one station reads it from the station's
   * own profile; an administrator's key can also read it from the admin API. Null when neither may.
   */
  async getLiveSetup(station: number | string): Promise<LiveSetup | null> {
    for (const path of [`/api/station/${encodeURIComponent(station)}/profile/edit`, `/api/admin/station/${encodeURIComponent(station)}`]) {
      try {
        return await this.get(path, liveSetupSchema);
      } catch (error) {
        if (error instanceof AzuraCastError && ["unauthorized", "not_found", "bad_response"].includes(error.code)) continue;
        throw error;
      }
    }
    return null;
  }

  async removeRequest(station: number | string, requestId: number): Promise<void> {
    await this.request(`/api/station/${encodeURIComponent(station)}/reports/requests/${requestId}`, "DELETE");
  }

  async clearRequests(station: number | string): Promise<void> {
    await this.request(`/api/station/${encodeURIComponent(station)}/reports/requests/clear`, "POST");
  }

  /** Runs each check an administrator needs when saving a connection. */
  async testConnection(): Promise<ConnectionReport> {
    const status = await this.getStatus();
    const stations = await this.listStations();
    return { status, stations, apiKey: await this.checkApiKey() };
  }

  private async checkApiKey(): Promise<ConnectionReport["apiKey"]> {
    if (!this.apiKey) return "not_provided";
    try {
      await this.request("/api/frontend/account/me");
      return "valid";
    } catch (error) {
      if (error instanceof AzuraCastError && error.code === "unauthorized") return "invalid";
      throw error;
    }
  }

  private async get<Schema extends z.ZodType>(path: string, schema: Schema): Promise<z.output<Schema>> {
    return this.parse(await this.request(path), schema);
  }

  private parse<Schema extends z.ZodType>(text: string, schema: Schema): z.output<Schema> {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new AzuraCastError("bad_response", "That address did not return AzuraCast API data.");
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new AzuraCastError("bad_response", "AzuraCast returned data in an unexpected format.");
    }
    return parsed.data;
  }

  private async request(path: string, method: "GET" | "POST" | "PUT" | "DELETE" = "GET", body?: unknown): Promise<string> {
    let url = new URL(`${this.baseUrl.pathname.replace(/\/$/, "")}${path}`, this.baseUrl);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const response = await this.send(url, method, body);
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel();
        url = this.nextHop(url, location);
        continue;
      }
      return this.readBody(response);
    }
    throw new AzuraCastError("bad_response", "AzuraCast redirected too many times.");
  }

  /** Redirects stay on the same host and never downgrade, so the key cannot leak. */
  private nextHop(current: URL, location: string): URL {
    const next = new URL(location, current);
    const downgrade = current.protocol === "https:" && next.protocol !== "https:";
    if (next.hostname !== current.hostname || downgrade) {
      throw new AzuraCastError("blocked_url", "AzuraCast redirected to a different address.");
    }
    return next;
  }

  private async send(url: URL, method: string, body?: unknown) {
    try {
      return await undiciFetch(url, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
        dispatcher: this.dispatcher,
        redirect: "manual",
        signal: AbortSignal.timeout(this.timeoutMs),
        headers: {
          Accept: "application/json",
          "User-Agent": "Auvyra",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}`, "X-API-Key": this.apiKey } : {}),
        },
      });
    } catch (error) {
      throw toNetworkError(error);
    }
  }

  private async readBody(response: Awaited<ReturnType<typeof undiciFetch>>): Promise<string> {
    if (response.status === 401 || response.status === 403) {
      throw new AzuraCastError("unauthorized", "AzuraCast rejected the API key.", response.status);
    }
    if (response.status === 404) {
      throw new AzuraCastError("not_found", "AzuraCast could not find that resource.", 404);
    }
    if (response.status === 429) {
      throw new AzuraCastError("rate_limited", "AzuraCast is rate limiting requests. Try again in a minute.", 429);
    }
    if (!response.ok) {
      const detail = await this.readText(response).catch(() => "");
      throw new AzuraCastError("server_error", `AzuraCast responded with HTTP ${response.status}.`, response.status, detail.slice(0, 2000));
    }
    return this.readText(response);
  }

  private async readText(response: Awaited<ReturnType<typeof undiciFetch>>): Promise<string> {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body ?? []) {
      size += chunk.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        throw new AzuraCastError("bad_response", "AzuraCast returned an unexpectedly large response.");
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
  }
}

function toNetworkError(error: unknown): AzuraCastError {
  if (error instanceof AzuraCastError) return error;
  const name = error instanceof Error ? error.name : "";
  if (name === "TimeoutError" || name === "AbortError") {
    return new AzuraCastError("timeout", "AzuraCast did not respond in time.");
  }
  // undici wraps connection failures, including those raised by the guarded lookup.
  const cause = (error as { cause?: unknown }).cause;
  if (cause instanceof AzuraCastError) return cause;
  return new AzuraCastError("network", "Could not reach that AzuraCast server.");
}

import { createDatabase, type DatabaseAdapter, type Station, type User } from "@auvyra/database";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { pauseEmailQueue } from "./email";
import {
  hasOwnArt,
  improveSong,
  loadSongDetails,
  lookUpOnSpotify,
  lookUpSong,
  normalize,
  peekSongDetails,
  resetSongDetails,
  saveSongDetails,
  songDetailsConfig,
  type Fetcher,
  type LookupConfig,
} from "./song-details";

const GROUP = "0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0";
const CLIENT = { clientId: "0123456789abcdef0123456789abcdef", clientSecret: "the-spotify-secret" };
const MUSICBRAINZ_ONLY: LookupConfig = { spotify: null };
const WITH_SPOTIFY: LookupConfig = { spotify: CLIENT };

const recording = (patch: Record<string, unknown> = {}) => ({
  score: 100,
  title: "September",
  "artist-credit": [{ name: "James Arthur" }],
  releases: [
    { title: "Now That's What I Call Music! 103", status: "Official", "release-group": { id: "c0c0c0c0-0000-0000-0000-000000000000", "primary-type": "Album", "secondary-types": ["Compilation"] } },
    { title: "September", status: "Official", "release-group": { id: GROUP, "primary-type": "Single" } },
  ],
  ...patch,
});

const spotifyTrack = (patch: Record<string, unknown> = {}) => ({
  name: "September",
  artists: [{ name: "James Arthur" }],
  album: { name: "Bitter Sweet Love", album_type: "album", images: [{ url: "https://i.scdn.co/image/small", width: 64 }, { url: "https://i.scdn.co/image/large", width: 640 }] },
  external_urls: { spotify: "https://open.spotify.com/track/abc123" },
  ...patch,
});

/** A stand-in for MusicBrainz, the Cover Art Archive and Spotify. */
function fakeServices({ recordings = [] as unknown[], tracks = [] as unknown[], art = true, status = 200, spotifyStatus = 200, tokenStatus = 200 } = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetcher: Fetcher = async (url, init) => {
    calls.push({ url, init });
    if (url.startsWith("https://musicbrainz.org/")) return new Response(JSON.stringify({ recordings }), { status });
    if (url.startsWith("https://coverartarchive.org/")) return new Response(null, { status: art ? 307 : 404 });
    if (url === "https://accounts.spotify.com/api/token") {
      const expected = `Basic ${Buffer.from(`${CLIENT.clientId}:${CLIENT.clientSecret}`).toString("base64")}`;
      const ok = tokenStatus === 200 && (init?.headers as Record<string, string>).Authorization === expected;
      return new Response(JSON.stringify(ok ? { access_token: "spotify-token", expires_in: 3600 } : { error: "invalid_client" }), { status: ok ? 200 : 400 });
    }
    if (url.startsWith("https://api.spotify.com/v1/search")) return new Response(JSON.stringify({ tracks: { items: tracks } }), { status: spotifyStatus });
    return new Response(null, { status: 404 });
  };
  const to = (prefix: string) => calls.filter((call) => call.url.startsWith(prefix));
  return { fetcher, calls, to };
}

afterEach(() => resetSongDetails());

describe("looking a song up on MusicBrainz", () => {
  it("finds the song by the first artist, ignoring the edit, and keeps AzuraCast's names unless only the spelling differs", async () => {
    const services = fakeServices({ recordings: [recording()] });
    const details = await lookUpSong("JAMES ARTHUR feat. Someone", "september (Radio Edit)", services.fetcher);
    expect(new URL(services.calls[0]!.url).searchParams.get("query")).toBe('recording:"september" AND artist:"JAMES ARTHUR"');
    expect(services.calls[0]!.init?.headers).toMatchObject({ "User-Agent": expect.stringMatching(/^Auvyra\/\S+ \( https:\/\/auvyra\.org \)$/) });
    expect(details).toEqual({ title: "september (Radio Edit)", artist: "JAMES ARTHUR feat. Someone", album: "September", art: `https://coverartarchive.org/release-group/${GROUP}/front-250`, spotify: null });
  });

  it("uses MusicBrainz's spelling when it's the same song and artist", async () => {
    const { fetcher } = fakeServices({ recordings: [recording({ title: "Beyoncé’s Song", "artist-credit": [{ name: "Beyoncé", joinphrase: " & " }, { name: "JAY-Z" }] })] });
    expect(await lookUpSong("beyonce and jay z", "BEYONCES SONG", fetcher)).toMatchObject({ title: "Beyoncé’s Song", artist: "Beyoncé & JAY-Z" });
  });

  it("prefers the album over singles and compilations, and leaves the album out if only compilations have it", async () => {
    const both = fakeServices({
      recordings: [
        recording({
          releases: [
            { title: "Single", status: "Official", "release-group": { id: GROUP, "primary-type": "Single" } },
            { title: "Back from the Edge", status: "Official", "release-group": { id: GROUP, "primary-type": "Album" } },
          ],
        }),
      ],
    });
    expect((await lookUpSong("James Arthur", "September", both.fetcher))?.album).toBe("Back from the Edge");
    const onlyCompilations = fakeServices({ recordings: [recording({ releases: [recording().releases[0]] })] });
    expect((await lookUpSong("James Arthur", "September", onlyCompilations.fetcher))?.album).toBe("");
  });

  it("only trusts a close match", async () => {
    expect(await lookUpSong("James Arthur", "September", fakeServices({ recordings: [recording({ score: 70 })] }).fetcher)).toBeNull();
    expect(await lookUpSong("James Arthur", "September", fakeServices({ recordings: [recording({ title: "September Song" })] }).fetcher)).toBeNull();
    expect(await lookUpSong("Earth, Wind & Fire", "September", fakeServices({ recordings: [recording()] }).fetcher)).toBeNull();
    expect(await lookUpSong("James Arthur", "September", fakeServices().fetcher)).toBeNull();
  });

  it("finds no art when the Cover Art Archive has none, and says when MusicBrainz is unhappy", async () => {
    expect((await lookUpSong("James Arthur", "September", fakeServices({ recordings: [recording()], art: false }).fetcher))?.art).toBeNull();
    await expect(lookUpSong("James Arthur", "September", fakeServices({ status: 503 }).fetcher)).rejects.toThrow("503");
  });

  it("matches names however they're written", () => {
    expect(normalize("Beyoncé & JAY-Z")).toBe(normalize("beyonce and jay z"));
    expect(normalize("Sigur Rós")).toBe("sigurros");
  });
});

describe("looking a song up on Spotify", () => {
  it("signs in with the app, searches in a market, and takes the track, its largest art and its link", async () => {
    const services = fakeServices({ tracks: [spotifyTrack({ album: { name: "Hits 2026", album_type: "compilation", images: [] } }), spotifyTrack()] });
    const details = await lookUpOnSpotify("JAMES ARTHUR", "september - Radio Edit", CLIENT, services.fetcher);
    // The artist's spelling is tidied; the title keeps "- Radio Edit", since it's a different recording.
    expect(details).toEqual({ title: "september - Radio Edit", artist: "James Arthur", album: "Bitter Sweet Love", art: "https://i.scdn.co/image/large", spotify: "https://open.spotify.com/track/abc123" });
    const search = new URL(services.to("https://api.spotify.com/")[0]!.url);
    expect(search.searchParams.get("q")).toBe('track:"september" artist:"JAMES ARTHUR"');
    expect(search.searchParams.get("market")).toBe("US");
    expect(services.to("https://api.spotify.com/")[0]!.init?.headers).toEqual({ Authorization: "Bearer spotify-token" });
    // The sign-in is kept for the next song.
    await lookUpOnSpotify("James Arthur", "September", CLIENT, services.fetcher);
    expect(services.to("https://accounts.spotify.com/")).toHaveLength(1);
  });

  it("matches a Spotify title with the edit in it, and several artists", async () => {
    const { fetcher } = fakeServices({ tracks: [spotifyTrack({ name: "Lonely Heart - Radio Edit", artists: [{ name: "Jax Jones" }, { name: "Martin Solveig" }] })] });
    expect(await lookUpOnSpotify("Jax Jones, Martin Solveig", "Lonely Heart", CLIENT, fetcher)).toMatchObject({ title: "Lonely Heart", artist: "Jax Jones, Martin Solveig" });
    expect(await lookUpOnSpotify("Someone Else", "Lonely Heart", CLIENT, fetcher)).toBeNull();
  });
});

describe("showing the details", () => {
  it("shows AzuraCast's details while looking, then MusicBrainz's, and looks each song up once", async () => {
    const services = fakeServices({ recordings: [recording()] });
    const song = { title: "SEPTEMBER", artist: "James Arthur", album: "", art: null };
    expect(improveSong(song, MUSICBRAINZ_ONLY, services.fetcher)).toEqual(song);
    expect(improveSong(song, MUSICBRAINZ_ONLY, services.fetcher)).toEqual(song);
    await vi.waitFor(() => expect(peekSongDetails("James Arthur", "SEPTEMBER", MUSICBRAINZ_ONLY, services.fetcher)).toBeTruthy());
    expect(improveSong(song, MUSICBRAINZ_ONLY, services.fetcher)).toEqual({ title: "September", artist: "James Arthur", album: "September", art: `https://coverartarchive.org/release-group/${GROUP}/front-250` });
    expect(services.to("https://musicbrainz.org/")).toHaveLength(1);
  });

  it("asks Spotify first, with the track's link, and MusicBrainz when Spotify doesn't have it or refuses", async () => {
    const spotify = fakeServices({ tracks: [spotifyTrack()], recordings: [recording()] });
    peekSongDetails("James Arthur", "September", WITH_SPOTIFY, spotify.fetcher);
    await vi.waitFor(() => expect(peekSongDetails("James Arthur", "September", WITH_SPOTIFY, spotify.fetcher)).toBeTruthy());
    expect(improveSong({ title: "September", artist: "James Arthur", art: null }, WITH_SPOTIFY, spotify.fetcher)).toMatchObject({ art: "https://i.scdn.co/image/large", spotify: "https://open.spotify.com/track/abc123" });
    expect(spotify.to("https://musicbrainz.org/")).toHaveLength(0);
    resetSongDetails();

    const refused = fakeServices({ recordings: [recording()], spotifyStatus: 403 });
    peekSongDetails("James Arthur", "September", WITH_SPOTIFY, refused.fetcher);
    await vi.waitFor(() => expect(peekSongDetails("James Arthur", "September", WITH_SPOTIFY, refused.fetcher)).toBeTruthy());
    const fromMusicBrainz = improveSong({ title: "September", artist: "James Arthur", art: null }, WITH_SPOTIFY, refused.fetcher);
    expect(fromMusicBrainz.art).toContain("coverartarchive.org");
    expect(fromMusicBrainz.spotify).toBeUndefined();
  });

  it("keeps the song's own art, and replaces AzuraCast's stand-in picture and http pictures", async () => {
    const services = fakeServices({ recordings: [recording()] });
    peekSongDetails("James Arthur", "September", MUSICBRAINZ_ONLY, services.fetcher);
    await vi.waitFor(() => expect(peekSongDetails("James Arthur", "September", MUSICBRAINZ_ONLY, services.fetcher)).toBeTruthy());
    const improve = (art: string) => improveSong({ title: "September", artist: "James Arthur", art }, MUSICBRAINZ_ONLY, services.fetcher).art;
    const own = "https://radio.example.com/api/station/1/art/abc-123.jpg";
    expect(improve(own)).toBe(own);
    expect(improve("https://radio.example.com/static/img/generic_song.jpg")).toContain("coverartarchive.org");
    // Discord can't show http pictures, so an https one is better.
    expect(improve("http://203.0.113.10/api/station/1/art/abc.jpg")).toContain("https://coverartarchive.org");
    expect(hasOwnArt(null)).toBe(false);
    expect(hasOwnArt("/demo-art/low-tide.svg")).toBe(true);
  });

  it("doesn't look up songs without an artist, such as a live show's name", () => {
    const services = fakeServices({ recordings: [recording()] });
    expect(peekSongDetails("", "Breakfast with Ana", MUSICBRAINZ_ONLY, services.fetcher)).toBeNull();
    expect(services.calls).toHaveLength(0);
  });
});

describe("the settings", () => {
  let server: MongoMemoryServer;
  let db: DatabaseAdapter;
  let station: Station;
  let owner: User;

  beforeAll(async () => {
    server = await MongoMemoryServer.create();
    vi.stubEnv("DATABASE_PROVIDER", "mongodb");
    vi.stubEnv("DATABASE_URL", server.getUri("auvyra-song-details"));
    vi.stubEnv("ENCRYPTION_KEY", "4d".repeat(32));
    vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
    pauseEmailQueue(true);
    db = await createDatabase({ provider: "mongodb", url: server.getUri("auvyra-song-details") });
    await db.connect();
    await db.initialize();
    station = await db.stations.create({ name: "Test FM", slug: "test-fm" });
    owner = await db.users.create({ email: "owner@example.com", name: "Olu", passwordHash: "x", role: "owner" });
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    pauseEmailQueue(false);
    await db.disconnect();
    await server.stop();
  });

  const context = () => ({ db, user: owner, stationId: station.id });

  it("are off until the station turns them on, and take effect straight away", async () => {
    expect(await loadSongDetails(db)).toEqual({ enabled: false, lyrics: false, spotify: { enabled: false, clientId: "", hasSecret: false } });
    // Lyrics have a switch of their own, apart from the rest of song details.
    expect(await saveSongDetails(context(), { enabled: false, lyrics: true })).toMatchObject({ ok: true });
    expect(await loadSongDetails(db)).toMatchObject({ enabled: false, lyrics: true });
    await saveSongDetails(context(), { enabled: false, lyrics: false });
    expect(await songDetailsConfig(db)).toBeNull();
    expect(await saveSongDetails(context(), { enabled: "yes" })).toMatchObject({ ok: false });
    expect(await saveSongDetails(context(), { enabled: true })).toMatchObject({ ok: true });
    expect(await songDetailsConfig(db)).toEqual({ spotify: null });
    const { items } = await db.activityLogs.list({ stationId: station.id });
    expect(items.map((log) => log.summary)).toContain("Turned on song details");
  });

  it("only take a Spotify app Spotify accepts, and keep its secret encrypted", async () => {
    const services = fakeServices();
    expect(await saveSongDetails(context(), { enabled: true, spotify: true }, services.fetcher)).toMatchObject({ ok: false, fields: { spotifyClientId: expect.any(String) } });
    expect(await saveSongDetails(context(), { enabled: true, spotify: true, spotifyClientId: "not-an-id", spotifyClientSecret: "x" }, services.fetcher)).toMatchObject({ ok: false });
    expect(await saveSongDetails(context(), { enabled: true, spotify: true, spotifyClientId: CLIENT.clientId, spotifyClientSecret: "wrong" }, services.fetcher)).toMatchObject({
      ok: false,
      fields: { spotifyClientSecret: "Spotify didn't accept that Client ID and secret." },
    });
    expect(await saveSongDetails(context(), { enabled: true, spotify: true, spotifyClientId: CLIENT.clientId, spotifyClientSecret: CLIENT.clientSecret }, services.fetcher)).toMatchObject({ ok: true });

    expect(await loadSongDetails(db)).toEqual({ enabled: true, lyrics: false, spotify: { enabled: true, clientId: CLIENT.clientId, hasSecret: true } });
    expect(JSON.stringify((await db.settings.get("system", "song.details"))?.value)).not.toContain(CLIENT.clientSecret);
    expect(await songDetailsConfig(db)).toEqual({ spotify: CLIENT });
    // Saving again without the secret keeps it (and checks it again).
    expect(await saveSongDetails(context(), { enabled: true, spotify: true, spotifyClientId: CLIENT.clientId }, services.fetcher)).toMatchObject({ ok: true });
    expect(await songDetailsConfig(db)).toEqual({ spotify: CLIENT });
  });
});

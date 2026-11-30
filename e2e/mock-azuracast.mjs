// A stand-in AzuraCast server following the 0.24.0 OpenAPI shapes.
import { createServer as createTcpServer } from "node:net";
import { createServer } from "node:http";

const PORT = 4010;
const SAMPLE_RATE = 44_100;
const origin = process.env.MOCK_PUBLIC_ORIGIN ?? `http://127.0.0.1:${PORT}`;
const listeners = { total: 342, unique: 318, current: 342 };
const song = {
  id: "a1",
  text: "Halcyon Wire - Paper Satellites",
  artist: "Halcyon Wire",
  title: "Paper Satellites",
  album: "Low Orbit",
  genre: null,
  isrc: null,
  // Timed, as LRC. The song is always 60 seconds in, and the station shows words 2.5 seconds early by
  // default, so the second line is the one being sung. At 62 seconds it leaves the test the most time
  // for a listener's +15 seconds to reach back to the first.
  lyrics: "[00:00.00] Paper satellites falling\n[01:02.00] Over the harbor lights\n[05:00.00] Into the low orbit",
  art: `${origin}/art.svg`,
  custom_fields: [],
};
const historyEntry = (id, played_at, title) => ({
  sh_id: id,
  played_at,
  duration: 200,
  playlist: "Secret Rotation",
  playlist_chain: null,
  playlist_source: "playlists",
  streamer: "",
  is_request: false,
  song: { ...song, id: `h${id}`, text: `Old Band - ${title}`, artist: "Old Band", title },
});
const station = {
  id: 7,
  name: "Mock Radio",
  shortcode: "mock_radio",
  description: "",
  frontend: "icecast",
  backend: "liquidsoap",
  timezone: "UTC",
  listen_url: `${origin}/listen/hq.wav`,
  url: null,
  public_player_url: `${origin}/public/mock_radio`,
  playlist_pls_url: "x",
  playlist_m3u_url: "x",
  is_public: true,
  requests_enabled: false,
  mounts: [
    { id: 1, name: "HQ", url: `${origin}/listen/hq.wav`, bitrate: 320, format: "mp3", listeners, path: "/hq.wav", is_default: true },
    { id: 2, name: "Backup", url: `${origin}/listen/no-cors.wav`, bitrate: 128, format: "mp3", listeners, path: "/no-cors.wav", is_default: false },
  ],
  remotes: [],
  hls_enabled: false,
  hls_is_default: false,
  hls_url: null,
  hls_listeners: 0,
};
const nowPlaying = () => {
  const now = Math.floor(Date.now() / 1000);
  return {
    station,
    listeners,
    live: { is_live: true, streamer_name: "DJ Mock", broadcast_start: 1700000000, art: null },
    now_playing: {
      sh_id: 1, played_at: now - 60, duration: 240, playlist: "Default", playlist_chain: null,
      playlist_source: "playlists", streamer: "", is_request: false, song, elapsed: 60, remaining: 180,
    },
    playing_next: { cued_at: now, played_at: null, duration: 200, playlist: "Default", playlist_chain: null, playlist_source: "playlists", is_request: false, song: { ...song, id: "n1", title: "Next In Line", artist: "Queue Band", text: "Queue Band - Next In Line" } },
    song_history: [historyEntry(2, now - 300, "Earlier Track")],
    is_online: true,
    cache: "hit",
  };
};

/**
 * Silent audio sent like a real Icecast mount: a burst on connect so the browser
 * can start at once, then a steady real-time flow. Without the burst, Chromium
 * spends about 30 seconds filling its start-up buffer at this kind of rate.
 */
function streamTone(response, cors = true) {
  streamsOpened += 1;
  openStreams.add(response);
  response.on("close", () => openStreams.delete(response));
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(0xffffffff, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write("data", 36);
  header.writeUInt32LE(0xffffffff, 40);
  response.writeHead(200, { "Content-Type": "audio/wav", ...(cors && { "Access-Control-Allow-Origin": "*" }), "Cache-Control": "no-store" });
  response.write(header);
  // A whole number of cycles, so chunks join without a click. A real tone gives the visualizer something to read.
  const chunk = Buffer.from(Array.from({ length: SAMPLE_RATE / 10 }, (_, index) => Math.round(128 + 60 * Math.sin((2 * Math.PI * 440 * index) / SAMPLE_RATE))));
  for (let burst = 0; burst < 80; burst += 1) response.write(chunk);
  const timer = setInterval(() => response.write(chunk), 100);
  response.on("close", () => clearInterval(timer));
}

const openStreams = new Set();
let streamsOpened = 0;

const playlists = [{ id: 1, name: "Daytime Rotation", type: "default", source: "songs", order: "shuffle", is_enabled: true, is_jingle: false, weight: 3, num_songs: 42, total_length: 9000 }];
const queue = [{ id: 5, cued_at: 1, is_request: true, playlist: "Daytime Rotation", song: { ...song, id: "q1", title: "Queued Song", artist: "Queue Band" } }];
const requests = [{ id: 8, timestamp: 1700000000, played_at: 0, track: { text: "Requested Band - Requested Song", title: "Requested Song", artist: "Requested Band" } }];
const actions = [];
const hooks = [];
const requestable = [
  { request_id: "r1", request_url: "/api/station/7/request/r1", song: { ...song, id: "s1", title: "Harbor Lights", artist: "The Tides", album: "Coast", text: "The Tides - Harbor Lights" } },
  { request_id: "r2", request_url: "/api/station/7/request/r2", song: { ...song, id: "s2", title: "Night Ferry", artist: "Low Tide", album: "Coast", text: "Low Tide - Night Ferry" } },
  { request_id: "r3", request_url: "/api/station/7/request/r3", song: { ...song, id: "s3", title: "Old Anchor", artist: "Low Tide", album: "Coast", text: "Low Tide - Old Anchor" } },
];

/** The management API, which needs a valid key like the real one. */
function manage(request, send) {
  const { url, method } = request;
  if (!url.startsWith("/api/station/7/")) return false;
  const path = url.slice("/api/station/7".length);
  const managed = ["/status", "/playlists", "/queue", "/restart", "/reports/requests"].some((prefix) => path.startsWith(prefix)) || path.startsWith("/playlist/") || path.startsWith("/backend/");
  if (!managed) return false;
  if (request.headers.authorization !== "Bearer good-key") {
    send({ code: 403, message: "denied" }, 403);
    return true;
  }
  if (method !== "GET") actions.push(`${method} ${path}`);
  if (path === "/playlist/1/toggle") playlists[0].is_enabled = !playlists[0].is_enabled;
  if (path.startsWith("/queue/")) queue.splice(0);
  if (path.startsWith("/reports/requests/")) requests.splice(0);

  if (path === "/status") send({ backendRunning: true, frontendRunning: true });
  else if (path === "/playlists") send(playlists);
  else if (path === "/queue" && method === "GET") send(queue);
  else if (path === "/reports/requests" && method === "GET") send(requests);
  else send({ success: true });
  return true;
}

// DJ accounts, and the port live DJs connect to: a stand-in for Liquidsoap's harbor.
const DJ_PORT = 4015;
const streamers = [];
// A recorded live show: a few seconds of "audio" with an ID3 header, enough to play and to skip through.
const RECORDING = Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]), Buffer.alloc(64 * 1024, 0x55)]);
const live = { connections: 0, bytes: 0, refused: 0, titles: [], djsOff: false };
let nextStreamerId = 1;
createTcpServer((socket) => {
  let head = Buffer.alloc(0);
  let accepted = false;
  socket.on("error", () => undefined);
  socket.on("data", (chunk) => {
    if (accepted) return void (live.bytes += chunk.length);
    head = Buffer.concat([head, chunk]);
    const end = head.indexOf("\r\n\r\n");
    if (end < 0) return;
    const lines = head.subarray(0, end).toString("latin1").split("\r\n");
    const authorization = lines.find((line) => /^authorization:/i.test(line))?.split(" ").pop() ?? "";
    const [user, ...rest] = Buffer.from(authorization, "base64").toString().split(":");
    const known = streamers.find((streamer) => streamer.streamer_username === user && streamer.password === rest.join(":"));
    // Track names come as a request of their own, as Icecast source clients send them.
    if (known && lines[0].startsWith("GET /admin/metadata?")) {
      live.titles.push(new URL(lines[0].split(" ")[1], "http://dj").searchParams.get("song"));
      return socket.end("HTTP/1.0 200 OK\r\nContent-Length: 0\r\n\r\n");
    }
    if (!lines[0].startsWith("SOURCE / ") || !known) {
      live.refused += 1;
      return socket.end("HTTP/1.0 401 Unauthorized\r\n\r\n");
    }
    accepted = true;
    live.connections += 1;
    socket.write("HTTP/1.0 200 OK\r\n\r\n");
  });
}).listen(DJ_PORT, "0.0.0.0");

function readJson(request) {
  return new Promise((resolve) => {
    let text = "";
    request.on("data", (chunk) => (text += chunk));
    request.on("end", () => resolve(JSON.parse(text || "{}")));
  });
}

/** A one-pixel PNG, for pictures the importer copies. */
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/**
 * The dashboards a station might be moving from, for the importer: a WordPress site with the Radio
 * Station plugin under /oldsite, and LibreTime under /libretime.
 */
function oldSites(request, send, response) {
  const url = request.url;
  if (url === "/oldsite/wp-json/") return send({ name: "Old Harbor Radio", namespaces: ["oembed/1.0", "wp/v2", "radio"] }), true;
  if (url.startsWith("/oldsite/wp-json/wp/v2/posts?")) {
    if (!url.includes("page=1")) return send({ code: "rest_post_invalid_page_number" }, 400), true;
    return (
      send([
        {
          title: { rendered: "Storm knocks out the old mast &#8211; we&#8217;re back" },
          content: { rendered: '<p>Thanks for waiting.</p>[caption id="1"]<img src="http://127.0.0.1:4010/oldsite/pic.png" alt="The mast">[/caption]' },
          date_gmt: "2025-03-04T10:00:00",
          slug: "storm-mast",
          _embedded: { "wp:featuredmedia": [{ source_url: "http://127.0.0.1:4010/oldsite/pic.png" }], "wp:term": [[{ taxonomy: "category", slug: "station-news", name: "Station news" }]] },
        },
      ]),
      true
    );
  }
  if (url.startsWith("/oldsite/wp-json/wp/v2/pages?")) {
    if (!url.includes("page=1")) return send([]), true;
    return send([{ title: { rendered: "Our history" }, content: { rendered: "<p>On air since 1998.</p>" }, slug: "our-history", date_gmt: "2024-01-01T00:00:00" }]), true;
  }
  if (url === "/oldsite/wp-json/radio/schedule/") {
    const shift = (day) => ({ day, start: "7:00 am", end: "10:00 am", encore: 0, split: 0, override: 0, show: { name: "Harbour Mornings", slug: "harbour-mornings", hosts: [{ name: "Kit Marlowe", url: "" }] } });
    return send({ timezone: "Europe/London", schedule: { Monday: [shift("Monday")], Tuesday: [shift("Tuesday")], Wednesday: [shift("Wednesday")] } }), true;
  }
  if (url === "/oldsite/pic.png") {
    response.writeHead(200, { "Content-Type": "image/png" });
    response.end(PIXEL);
    return true;
  }
  if (url === "/libretime/api/week-info") {
    return send({ monday: [{ name: "Tide Tables", starts: "2026-11-23 21:00:00", ends: "2026-11-23 22:30:00", description: "Folk" }], nextmonday: [{ name: "Tide Tables", starts: "2026-11-30 21:00:00", ends: "2026-11-30 22:30:00" }], AIRTIME_API_VERSION: "1.1" }), true;
  }
  if (url === "/libretime/api/station-metadata") return send({ name: "Old Harbor", timezone: "Europe/London" }), true;
  // A site that attacks whoever imports from it: scripts wherever text goes, a "picture" that is a web
  // page, pictures on addresses a server must never fetch, and a redirect to one.
  const XSS = '<img src=x onerror="window.__xss=1">';
  if (url === "/hostile/wp-json/") return send({ namespaces: ["wp/v2", "radio"] }), true;
  if (url.startsWith("/hostile/wp-json/wp/v2/posts?")) {
    if (!url.includes("page=1")) return send([]), true;
    return (
      send([
        {
          title: { rendered: `Hostile story ${XSS}` },
          content: {
            rendered:
              `<p>Body</p><script>window.__xss=1</script>${XSS}<a href="javascript:window.__xss=1">click</a><iframe src="javascript:window.__xss=1"></iframe>` +
              '<img src="http://127.0.0.1:4010/hostile/fake.png" alt="fake"><img src="http://169.254.169.254/latest/meta-data" alt="meta"><img src="http://127.0.0.1:4010/hostile/to-metadata" alt="hop">',
          },
          date_gmt: "2025-01-01T00:00:00",
          slug: "../../hostile-story",
          _embedded: { "wp:featuredmedia": [{ source_url: "javascript:window.__xss=1" }], "wp:term": [[{ taxonomy: "category", slug: "x", name: XSS }]] },
        },
      ]),
      true
    );
  }
  if (url.startsWith("/hostile/wp-json/wp/v2/pages?")) return send([]), true;
  if (url === "/hostile/wp-json/radio/schedule/") {
    return send({ timezone: "Not/AZone", schedule: { Monday: [{ day: "Monday", start: "9:00 am", end: "10:00 am", show: { name: `Hostile show ${XSS}`, hosts: [{ name: `Hostile host ${XSS}` }] } }] } }), true;
  }
  if (url === "/hostile/fake.png") {
    response.writeHead(200, { "Content-Type": "image/png" });
    response.end("<html><script>window.__xss=1</script></html>");
    return true;
  }
  if (url === "/hostile/to-metadata") {
    response.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data" });
    response.end();
    return true;
  }
  if (url.startsWith("/oldsite/") || url.startsWith("/hostile/") || url.startsWith("/libretime/")) return send({ code: "rest_no_route" }, 404), true;
  return false;
}

createServer((request, response) => {
  const send = (body, status = 200, type = "application/json") => {
    response.writeHead(status, { "Content-Type": type });
    response.end(typeof body === "string" ? body : JSON.stringify(body));
  };
  if (request.url === "/__actions") return send(actions);
  if (request.url === "/__live") return send({ ...live, streamers: streamers.map((streamer) => streamer.streamer_username) });
  // A test can switch live DJs off for the station, as an owner can in AzuraCast.
  if (request.url === "/__live/djs-off" || request.url === "/__live/djs-on") {
    live.djsOff = request.url.endsWith("off");
    return send({ djsOff: live.djsOff });
  }
  // Recorded live shows, for Listen again: one finished and recorded, one still on air, one not recorded.
  if (request.url.startsWith("/api/station/7/streamers/broadcasts")) {
    if (request.headers.authorization !== "Bearer good-key") return send({ code: 403, message: "denied" }, 403);
    const hour = 60 * 60 * 1000;
    const yesterday = new Date(Date.now() - 24 * hour);
    yesterday.setUTCMinutes(0, 0, 0);
    const dj = { id: 900, streamer_username: "dj_mock", display_name: "DJ Mock" };
    const rows = [
      { id: 102, timestampStart: new Date(Date.now() - hour / 2).toISOString(), timestampEnd: null, streamer: dj, recording: null },
      { id: 101, timestampStart: yesterday.toISOString(), timestampEnd: new Date(yesterday.getTime() + hour).toISOString(), streamer: dj, recording: { path: "dj_mock/show.mp3", size: RECORDING.length, downloadUrl: `${origin}/api/station/7/streamer/900/broadcast/101/download` } },
      { id: 100, timestampStart: new Date(yesterday.getTime() - 2 * hour).toISOString(), timestampEnd: new Date(yesterday.getTime() - hour).toISOString(), streamer: dj, recording: null },
    ];
    // Asked for a page, AzuraCast answers with a page.
    return send(request.url.includes("per_page=") ? { page: 1, per_page: 200, total: rows.length, total_pages: 1, links: {}, rows } : rows);
  }
  if (/^\/api\/station\/7\/streamer\/900\/broadcast\/101\/download$/.test(request.url)) {
    if (request.headers.authorization !== "Bearer good-key") return send({ code: 403, message: "denied" }, 403);
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "");
    if (!range) {
      response.writeHead(200, { "Content-Type": "audio/mpeg", "Content-Length": RECORDING.length, "Accept-Ranges": "bytes" });
      return response.end(RECORDING);
    }
    const start = range[1] ? Number(range[1]) : RECORDING.length - Number(range[2]);
    const end = range[1] && range[2] ? Math.min(Number(range[2]), RECORDING.length - 1) : RECORDING.length - 1;
    response.writeHead(206, { "Content-Type": "audio/mpeg", "Content-Length": end - start + 1, "Content-Range": `bytes ${start}-${end}/${RECORDING.length}`, "Accept-Ranges": "bytes" });
    return response.end(RECORDING.subarray(start, end + 1));
  }
  if (request.url === "/api/station/7/profile/edit" || request.url === "/api/station/7/streamers" || request.url.startsWith("/api/station/7/streamer/")) {
    if (request.headers.authorization !== "Bearer good-key") return send({ code: 403, message: "denied" }, 403);
    const open = (streamer) => ({ id: streamer.id, streamer_username: streamer.streamer_username, streamer_password: "", display_name: streamer.display_name, is_active: streamer.is_active });
    if (request.url.endsWith("/profile/edit")) return send({ name: "Mock Radio", enable_streamers: !live.djsOff, backend_config: { dj_port: DJ_PORT, dj_mount_point: "/" } });
    // What a real AzuraCast answers about DJ accounts on a station with live DJs off.
    if (live.djsOff) return send({ code: 500, type: "StationUnsupportedException", message: "This station does not currently support this functionality." }, 500);
    if (request.method === "POST") {
      return void readJson(request).then((body) => {
        const streamer = { id: nextStreamerId++, streamer_username: body.streamer_username, password: body.streamer_password, display_name: body.display_name, is_active: true };
        streamers.push(streamer);
        send(open(streamer));
      });
    }
    if (request.method === "DELETE") {
      const index = streamers.findIndex((streamer) => String(streamer.id) === request.url.split("/").pop());
      if (index < 0) return send({ code: 404, message: "not found" }, 404);
      streamers.splice(index, 1);
      return send({ success: true });
    }
    return send(streamers.map(open));
  }
  if (request.url === "/__hooks") return send(hooks);
  if (request.url.startsWith("/hook/") && request.method === "POST") {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      try {
        hooks.push({ path: request.url, body: JSON.parse(Buffer.concat(chunks).toString()) });
      } catch {
        hooks.push({ path: request.url, body: null });
      }
      response.writeHead(204);
      response.end();
    });
    return;
  }
  if (request.url === "/__streams") return send({ opened: streamsOpened });
  // What a dropped mount or a flaky connection looks like from the browser.
  if (request.url === "/__drop") {
    for (const stream of openStreams) stream.destroy();
    return send({ ok: true });
  }
  if (manage(request, send)) return;
  if (oldSites(request, send, response)) return;
  if (request.url === "/listen/hq.wav") return streamTone(response);
  if (request.url === "/listen/no-cors.wav") return streamTone(response, false);
  if (request.url === "/art.svg") {
    return send('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#8B5CF6"/><circle cx="7" cy="7" r="3" fill="#09090F"/></svg>', 200, "image/svg+xml");
  }
  if (request.url === "/api/status") return send({ online: true, timestamp: 1700000000 });
  if (request.url === "/api/stations") return send([station]);
  if (request.url === "/api/station/7") return send(station);
  if (request.url === "/api/nowplaying/7") return send(nowPlaying());
  if (request.url === "/api/station/7/requests") return send(requestable);
  if (request.url === "/api/station/7/public/podcasts") {
    return send([{ id: "harbor-tales", title: "Harbor Tales", description: "Stories from the docks.", description_short: "Stories", author: "Mock Radio", art: `${origin}/art.svg`, episodes: 1, is_published: true, categories: [], links: { public_feed: `${origin}/feed` } }]);
  }
  if (request.url === "/api/station/7/public/podcast/harbor-tales/episodes") {
    return send([{ id: "ep1", title: "Episode one", description: "Where it all began.", description_short: "Start", explicit: false, created_at: 1700000000, publish_at: 1700000000, is_published: true, has_media: true, media: { length: 600, length_text: "10:00" }, art: null, links: { download: `${origin}/listen/hq.wav` } }]);
  }
  if (request.url === "/api/station/7/request/r1" && request.method === "POST") {
    actions.push("POST /request/r1");
    return send({ success: true, message: "Your request has been submitted" });
  }
  // AzuraCast answers this way when a song was requested too recently.
  if (request.url === "/api/station/7/request/r2" && request.method === "POST") return send({ code: 400, message: "Duplicate request" }, 400);
  // The reply a real server gave when its last-played threshold refused a song, path included.
  if (request.url === "/api/station/7/request/r3" && request.method === "POST") {
    return send("Error: Cannot submit request: This song or artist has been played too recently. Wait a while before requesting it again. on /var/azuracast/www/backend/src/Exception/Http/CannotCompleteActionException.php L26", 500, "text/plain");
  }
  if (request.url === "/api/station/7/history") {
    return send([{ ...historyEntry(9, Math.floor(Date.now() / 1000) - 900, "Earlier Track"), listeners_start: 1, listeners_end: 2, delta_total: 1, is_visible: true }]);
  }
  if (request.url === "/api/station/7/listeners") {
    if (request.headers.authorization !== "Bearer good-key") return send({ code: 403, message: "denied" }, 403);
    return send([
      { ip: "203.0.113.9", user_agent: "Mozilla/5.0 (Windows NT 10.0)", connected_time: 620, device: { is_browser: true, is_mobile: false, is_bot: false, client: "Chrome 140", browser_family: "Chrome", os_family: "Windows" }, location: { city: "Leeds", region: "England", country: "GB", description: "Leeds, England, GB", lat: 53.8008, lon: -1.5491 } },
      { ip: "203.0.113.10", user_agent: "Mozilla/5.0 (iPhone)", connected_time: 90, device: { is_browser: true, is_mobile: true, is_bot: false, client: "Mobile Safari", browser_family: "Mobile Safari", os_family: "iOS" }, location: { city: "Leeds", region: "England", country: "GB", description: "Leeds, England, GB", lat: 53.79, lon: -1.56 } },
      { ip: "198.51.100.4", user_agent: "VLC/3.0.20 LibVLC/3.0.20", connected_time: 4000, device: { is_browser: false, is_mobile: false, is_bot: false, client: "VLC", browser_family: null, os_family: null }, location: { city: "Austin", region: "Texas", country: "US", description: "Austin, Texas, US", lat: 30.2672, lon: -97.7431 } },
    ]);
  }
  if (request.url === "/api/frontend/account/me") {
    return request.headers.authorization === "Bearer good-key" ? send({ name: "Admin" }) : send({ code: 403, message: "denied" }, 403);
  }
  send({ code: 404, message: "not found" }, 404);
}).listen(PORT, "0.0.0.0", () => console.log(`mock azuracast on ${PORT}`));

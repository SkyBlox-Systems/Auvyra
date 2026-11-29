import { describe, expect, it } from "vitest";
import type { NowPlaying } from "@auvyra/azuracast";
import type { ListenerSample } from "@auvyra/database";
import { listenerHeatmap } from "./analytics";
import { toNowPlayingView, toPlayerView, toStreamOnlyView } from "./azuracast";
import { contrastRatio, THEMES } from "./branding";
import { dashboardNavItems, findNavItem, navForRole } from "./dashboard-nav";
import { formatDuration, formatRelative, formatShowTime, fromLocalInput, toLocalInput } from "./format";
import { addressFrom, createRateLimiter } from "./rate-limit";
import { toSlug } from "./slug";
import { createTtlCache } from "./ttl-cache";

describe("site themes", () => {
  // WCAG AA for normal text is 4.5:1. Main text aims for the stricter 7:1.
  it.each(Object.entries(THEMES))("keeps %s readable on every background", (_key, theme) => {
    for (const background of [theme.background, theme.surface, theme.elevated]) {
      expect(contrastRatio(theme.foreground, background)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(theme.muted, background)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("sets each theme apart, and files it under the right mode", () => {
    expect(new Set(Object.values(THEMES).map((theme) => theme.background)).size).toBe(Object.keys(THEMES).length);
    for (const theme of Object.values(THEMES)) {
      expect(contrastRatio(theme.background, "#ffffff") > contrastRatio(theme.background, "#000000")).toBe(theme.mode === "dark");
    }
  });
});

describe("a visitor's address behind a proxy", () => {
  it("is the one the proxy wrote, not one the visitor typed", () => {
    // nginx appends what it saw. The visitor sent the first two themselves.
    expect(addressFrom("1.1.1.1, 2.2.2.2, 203.0.113.9")).toBe("203.0.113.9");
    expect(addressFrom("203.0.113.9")).toBe("203.0.113.9");
    // Changing the made-up part changes nothing, so it buys no fresh rate limit.
    expect(addressFrom("9.9.9.9, 203.0.113.9")).toBe(addressFrom("8.8.8.8, 203.0.113.9"));
  });

  it("counts back through a CDN in front of the web server", () => {
    expect(addressFrom("spoofed, 203.0.113.9, 198.51.100.1", 2)).toBe("203.0.113.9");
    expect(addressFrom("203.0.113.9, 198.51.100.1", 2)).toBe("203.0.113.9");
  });

  it("believes nothing when the header is missing or shorter than the settings say", () => {
    expect(addressFrom(null)).toBe("unknown");
    expect(addressFrom("")).toBe("unknown");
    expect(addressFrom(" , ")).toBe("unknown");
    expect(addressFrom("203.0.113.9", 2)).toBe("unknown");
    expect(addressFrom("203.0.113.9", 0)).toBe("unknown");
  });
});

describe("rate limiter", () => {
  it("blocks after the limit and recovers once the window passes", () => {
    let time = 0;
    const limiter = createRateLimiter({ limit: 2, windowMs: 1000, now: () => time });
    expect(limiter.consume("a").allowed).toBe(true);
    expect(limiter.consume("a").allowed).toBe(true);
    const blocked = limiter.consume("a");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(1);
    expect(limiter.consume("b").allowed).toBe(true);
    time = 1001;
    expect(limiter.consume("a").allowed).toBe(true);
  });

  it("resets a key after success", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    limiter.consume("a");
    limiter.consume("a");
    limiter.reset("a");
    expect(limiter.consume("a").allowed).toBe(true);
  });
});

describe("date pickers", () => {
  it("round-trips an instant through a local date field", () => {
    expect(fromLocalInput(toLocalInput("2030-06-01T14:00:00.000Z"))).toBe("2030-06-01T14:00:00.000Z");
  });

  it("treats anything unreadable as no date", () => {
    expect(fromLocalInput("")).toBe("");
    expect(toLocalInput("nonsense")).toBe("");
  });
});

describe("listenerHeatmap", () => {
  const sample = (listeners: number, createdAt: string) => ({ listeners, createdAt: new Date(createdAt) }) as ListenerSample;

  it("averages by weekday and hour in the station's own time", () => {
    // Late on Sunday in London is already Monday morning in Tokyo.
    const cells = listenerHeatmap([sample(10, "2026-11-01T23:30:00Z"), sample(20, "2026-11-01T23:40:00Z")], "Asia/Tokyo");
    expect(cells).toHaveLength(7 * 24);
    expect(cells[8]).toEqual({ day: 0, hour: 8, average: 15 });
    expect(cells.filter((cell) => cell.average !== null)).toHaveLength(1);
  });

  it("keeps an hour with a real zero apart from an hour with no reading", () => {
    const cells = listenerHeatmap([sample(0, "2026-11-02T10:00:00Z")], "UTC");
    expect(cells[10]?.average).toBe(0);
    expect(cells[11]?.average).toBeNull();
  });
});

describe("toSlug", () => {
  it.each([
    ["Neon Drive FM", "neon-drive-fm"],
    ["  Café Ràdio!! ", "cafe-radio"],
    ["電台", "station"],
  ])("converts %s", (input, expected) => {
    expect(toSlug(input)).toBe(expected);
  });
});

describe("formatting", () => {
  it("formats track durations", () => {
    expect(formatDuration(65)).toBe("1:05");
  });

  it("formats relative times", () => {
    const now = new Date("2026-01-01T12:00:00Z");
    expect(formatRelative(new Date("2026-01-01T11:59:50Z"), now)).toBe("just now");
    expect(formatRelative(new Date("2026-01-01T09:00:00Z"), now)).toBe("3 hours ago");
    expect(formatRelative(new Date("2025-12-31T09:00:00Z"), now)).toBe("yesterday");
  });

  it("shows times in the station's zone", () => {
    expect(
      formatShowTime(new Date("2026-01-05T20:00:00Z"), new Date("2026-01-05T22:00:00Z"), "Asia/Tokyo"),
    ).toBe("Tue 05:00–07:00");
    expect(
      formatShowTime(new Date("2026-01-05T20:00:00Z"), new Date("2026-01-05T22:00:00Z"), "Asia/Tokyo", { date: true }),
    ).toBe("Tue, Jan 6 · 05:00–07:00");
  });
});

describe("now-playing view", () => {
  it("exposes nothing from the station record that the browser does not need", () => {
    const view = toNowPlayingView({
      station: { name: "Test FM", listen_url: "https://private.example/stream" },
      listeners: { total: 5, unique: 4, current: 5 },
      live: { is_live: false, streamer_name: "", broadcast_start: null, art: null },
      now_playing: {
        played_at: 1,
        duration: 200,
        song: { title: "", text: "Artist - Title", artist: "Artist", art: null },
      },
      is_online: true,
    } as unknown as NowPlaying);
    expect(JSON.stringify(view)).not.toContain("private.example");
    expect(view).toMatchObject({ state: "ok", listeners: 5, song: { title: "Artist - Title" } });
  });
});

describe("public player view", () => {
  const data = {
    station: {
      name: "Test FM",
      mounts: [
        { name: "Low", url: "https://radio.example/low.mp3", bitrate: 64, format: "mp3", is_default: false },
        { name: "High", url: "https://radio.example/high.mp3", bitrate: 320, format: "mp3", is_default: true },
      ],
      remotes: [],
      hls_enabled: false,
      listen_url: null,
    },
    listeners: { total: 5, unique: 4, current: 5 },
    live: { is_live: false, streamer_name: "", broadcast_start: null, art: null },
    now_playing: null,
    playing_next: null,
    song_history: [],
    is_online: true,
  } as unknown as NowPlaying;

  it("hides the listener count unless the station opts in", () => {
    expect(toPlayerView(data, null, false)).toMatchObject({ listeners: null });
    expect(toPlayerView(data, null, true)).toMatchObject({ listeners: 5 });
  });

  it("offers the preferred stream first without repeating it", () => {
    const view = toPlayerView(data, "https://radio.example/low.mp3", false);
    const urls = view.state === "ok" ? view.streams.map((stream) => stream.url) : [];
    expect(urls).toEqual(["https://radio.example/low.mp3", "https://radio.example/high.mp3"]);
  });

  it("still offers the stream when only the track details are missing", () => {
    const view = toStreamOnlyView(data.station, null);
    expect(view).toMatchObject({ state: "ok", hasTrackInfo: false, song: null, listeners: null });
    expect(view.state === "ok" && view.streams[0]?.url).toBe("https://radio.example/high.mp3");
  });

  it("reports unavailable when a station has no streams at all", () => {
    expect(toStreamOnlyView({ ...data.station, mounts: [] }, null)).toEqual({ state: "unavailable" });
  });

  it("falls back to the default mount with no preference", () => {
    const view = toPlayerView(data, null, false);
    expect(view.state === "ok" && view.streams[0]?.url).toBe("https://radio.example/high.mp3");
  });
});

describe("ttl cache", () => {
  it("shares one load between concurrent callers", async () => {
    const cache = createTtlCache<number>(1000);
    let loads = 0;
    const load = async () => {
      loads += 1;
      return loads;
    };
    expect(await Promise.all([cache.get("a", load), cache.get("a", load), cache.get("a", load)])).toEqual([1, 1, 1]);
    expect(loads).toBe(1);
  });

  it("reloads after expiry and delete", async () => {
    let time = 0;
    const cache = createTtlCache<number>(1000, () => time);
    let loads = 0;
    const load = async () => (loads += 1);
    await cache.get("a", load);
    time = 999;
    await cache.get("a", load);
    expect(loads).toBe(1);
    time = 1001;
    await cache.get("a", load);
    expect(loads).toBe(2);
    cache.delete("a");
    await cache.get("a", load);
    expect(loads).toBe(3);
  });

  it("does not keep a failed load", async () => {
    const cache = createTtlCache<number>(1000);
    await expect(cache.get("a", () => Promise.reject(new Error("no")))).rejects.toThrow();
    expect(await cache.get("a", async () => 7)).toBe(7);
  });
});

describe("dashboard navigation", () => {
  it("has unique routes", () => {
    const hrefs = dashboardNavItems.map((item) => item.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("finds items by exact path only", () => {
    expect(findNavItem("/dashboard/news")?.title).toBe("News");
    expect(findNavItem("/dashboard/news/extra")).toBeUndefined();
  });
});

describe("dashboard menu", () => {
  const titles = (role: Parameters<typeof navForRole>[0]) => navForRole(role).flatMap((group) => group.items.map((item) => item.title));

  it("shows the owner everything", () => {
    expect(titles("owner")).toHaveLength(dashboardNavItems.length);
  });

  it("only shows each role what it can open", () => {
    expect(titles("administrator")).not.toContain("System Settings");
    expect(titles("administrator")).toContain("User Management");
    expect(titles("editor")).toContain("Newsletter");
    expect(titles("editor")).not.toContain("Integrations");
    expect(titles("presenter")).toEqual(expect.arrayContaining(["Dashboard", "Studio", "Shoutouts", "Schedule"]));
    for (const hidden of ["Presenter Dashboard", "Media Library", "Newsletter"]) expect(titles("presenter")).not.toContain(hidden);
    expect(titles("writer")).toEqual(["Dashboard", "News", "Articles", "Media Library"]);
    expect(titles("viewer")).toEqual(expect.arrayContaining(["Dashboard", "News", "Schedule", "Team Members"]));
    for (const hidden of ["Studio", "Media Library", "Shoutouts", "Applications", "Site Builder"]) expect(titles("viewer")).not.toContain(hidden);
  });

  it("drops a heading with nothing under it", () => {
    expect(navForRole("viewer").map((group) => group.title)).not.toContain("Configuration");
    expect(navForRole("viewer").every((group) => group.items.length > 0)).toBe(true);
  });
});

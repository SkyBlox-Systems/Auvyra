import { describe, expect, it } from "vitest";
import { announcementEmbed, COMMANDS, createLimiter, historyEmbed, nowPlayingButtons, nowPlayingEmbed, parseButton, plain, pollButtons, pollEmbed, presenceText, presentersEmbed, scheduleEmbed, shoutoutButtons, shoutoutEmbed } from "./content";

const playing = {
  station: "Night Harbor FM",
  siteUrl: "https://radio.example.com",
  color: "#8b5cf6",
  title: "Paper Satellites",
  artist: "Halcyon Wire",
  album: "Low Orbit",
  art: "https://radio.example.com/art.jpg",
  live: "",
  listeners: 12,
  next: { title: "Night Ferry", artist: "Low Tide" },
  online: true,
};

describe("what the Discord bot says", () => {
  it("shows the song, the artist, the art, listeners and what's next", () => {
    expect(nowPlayingEmbed(playing)).toEqual({
      title: "Paper Satellites",
      description: "Halcyon Wire\nLow Orbit",
      url: "https://radio.example.com",
      color: 0x8b5cf6,
      thumbnail: { url: "https://radio.example.com/art.jpg" },
      fields: [
        { name: "Listening", value: "12", inline: true },
        { name: "Up next", value: "Night Ferry · Low Tide", inline: false },
      ],
      footer: { text: "Night Harbor FM · /listen to play it here" },
    });
  });

  it("leaves out http art and hidden listener counts, and says when the station is off air", () => {
    const embed = nowPlayingEmbed({ ...playing, art: "http://203.0.113.10/art.jpg", listeners: null, next: null, live: "Ana" });
    expect(embed.thumbnail).toBeUndefined();
    expect(embed.fields).toEqual([{ name: "Live", value: "Ana", inline: true }]);
    expect(nowPlayingEmbed({ ...playing, online: false }).title).toBe("Night Harbor FM is off air");
  });

  it("lists what's on now and coming up, in the station's time zone", () => {
    const show = (name: string, start: string, end: string, presenters = "") => ({ name, startsAt: new Date(start), endsAt: new Date(end), presenters });
    const embed = scheduleEmbed("Night Harbor FM", show("Late Transit", "2026-11-14T23:00:00Z", "2026-11-15T01:00:00Z", "Ana Reyes"), [show("Morning Fog", "2026-11-16T06:00:00Z", "2026-11-16T08:00:00Z")], "Europe/London");
    expect(embed.fields?.[0]).toEqual({ name: "On air now", value: "**Late Transit** with Ana Reyes\nUntil Sun 01:00" });
    expect(embed.fields?.[1]?.value).toBe("Mon 06:00 · **Morning Fog**");
    expect(scheduleEmbed("Night Harbor FM", null, [], "Europe/London").description).toBe("Nothing is scheduled for the week ahead.");
  });

  it("puts the song in its status, and keeps announcements safe", () => {
    expect(presenceText("Paper Satellites", "Halcyon Wire", "Night Harbor FM")).toBe("Paper Satellites – Halcyon Wire");
    expect(presenceText(null, null, "Night Harbor FM")).toBe("Night Harbor FM");
    expect(announcementEmbed({ title: "x".repeat(300), imageUrl: "http://insecure.example/a.png" }).title).toHaveLength(256);
    expect(announcementEmbed({ title: "Late Transit is on air now", imageUrl: "http://insecure.example/a.png" }).thumbnail).toBeUndefined();
  });

  it("has its commands, with a song search and a length limit on shoutouts", () => {
    expect(COMMANDS.map((command) => command.name)).toEqual(["listen", "stop", "nowplaying", "history", "like", "schedule", "presenters", "poll", "remind", "request", "shoutout"]);
    expect(COMMANDS.every((command) => /^[a-z]{1,32}$/.test(command.name) && command.description.length <= 100)).toBe(true);
    expect(COMMANDS.find((command) => command.name === "request")?.options?.[0]).toMatchObject({ autocomplete: true });
    expect(COMMANDS.find((command) => command.name === "shoutout")?.options?.[0]).toMatchObject({ max_length: 280 });
  });

  it("links to the website, requests and Spotify under now playing, over https only", () => {
    const row = nowPlayingButtons({ siteUrl: "https://radio.example.com/", requests: true, title: "Paper Satellites", artist: "Halcyon Wire" });
    expect(row[0]?.components).toEqual([
      { type: 2, style: 5, label: "Listen on the website", url: "https://radio.example.com/listen" },
      { type: 2, style: 5, label: "Request a song", url: "https://radio.example.com/requests" },
      { type: 2, style: 5, label: "Find on Spotify", url: "https://open.spotify.com/search/Halcyon%20Wire%20Paper%20Satellites" },
    ]);
    const exact = nowPlayingButtons({ siteUrl: "http://localhost:3000", requests: true, title: "x", artist: "y", spotify: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" });
    expect(exact[0]?.components).toEqual([{ type: 2, style: 5, label: "Listen on Spotify", url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" }]);
    expect(nowPlayingButtons({ siteUrl: "http://localhost:3000", requests: false, title: null, artist: "" })).toEqual([]);
  });

  it("lists recent songs and presenters", () => {
    const history = historyEmbed("Night Harbor FM", [{ title: "Paper Satellites", artist: "Halcyon Wire", playedAt: Date.UTC(2026, 10, 20, 18, 5) / 1000 }], "Europe/London");
    expect(history.description).toBe("`18:05` **Paper Satellites** · Halcyon Wire");
    expect(historyEmbed("Night Harbor FM", [], "Europe/London").description).toBe("Nothing has played yet.");
    const presenters = presentersEmbed("Night Harbor FM", [{ name: "Ana Reyes", slug: "ana-reyes", bio: "Late nights." }], "https://radio.example.com");
    expect(presenters.description).toBe("[**Ana Reyes**](https://radio.example.com/presenters/ana-reyes)\nLate nights.");
  });

  it("shows a poll's options as buttons, then its results as bars", () => {
    const poll = { id: "p1", question: "More of what?", open: true, total: 4, options: [{ id: "a", label: "Ambient", votes: 3, percent: 75 }, { id: "b", label: "Old soul", votes: 1, percent: 25 }] };
    expect(pollButtons(poll)[0]?.components).toEqual([
      { type: 2, style: 2, label: "Ambient", custom_id: "poll:p1:a" },
      { type: 2, style: 2, label: "Old soul", custom_id: "poll:p1:b" },
    ]);
    expect(pollEmbed(poll, false).description).toBe("Choose one below. You get one vote.");
    expect(pollEmbed(poll, true).description).toContain("**Ambient**\n████████░░ 75% (3)");
    expect(pollButtons({ ...poll, open: false })).toEqual([]);
    expect(pollButtons({ ...poll, options: Array.from({ length: 12 }, (_, index) => ({ id: String(index), label: String(index), votes: 0, percent: 0 })) }).map((row) => row.components.length)).toEqual([5, 5, 2]);
  });

  it("gives waiting shoutouts Approve and Hide, and reads the buttons back", () => {
    expect(shoutoutButtons("abc", "pending")[0]?.components.map((button) => "custom_id" in button && button.custom_id)).toEqual(["shout:approved:abc", "shout:hidden:abc"]);
    expect(shoutoutButtons("abc", "approved")).toEqual([]);
    expect(shoutoutEmbed({ name: "Sam", message: "Hello!", status: "approved" }, "Olu").footer).toEqual({ text: "Approved by Olu" });
    expect(parseButton("shout:approved:abc")).toEqual({ kind: "shoutout", status: "approved", id: "abc" });
    expect(parseButton("poll:p1:a")).toEqual({ kind: "poll", pollId: "p1", optionId: "a" });
    expect(parseButton("shout:deleted:abc")).toBeNull();
    expect(parseButton("something-else")).toBeNull();
  });

  it("limits each person, and lets them in again later", () => {
    let now = 0;
    const allow = createLimiter(2, 60_000, () => now);
    expect([allow("a"), allow("a"), allow("a"), allow("b")]).toEqual([true, true, false, true]);
    now = 61_000;
    expect(allow("a")).toBe(true);
  });
});

describe("what the bot will play", () => {
  it("is a web stream and nothing else", async () => {
    const { isWebStream } = await import("./voice");
    expect(isWebStream("https://radio.example.com/listen/station/radio.mp3")).toBe(true);
    expect(isWebStream("http://10.0.0.5:8000/radio.mp3")).toBe(true);
    for (const address of ["file:///etc/passwd", "concat:/etc/passwd|/etc/hosts", "/etc/passwd", "-version", "rtmp://example.com/live", "pipe:0", ""]) expect(isWebStream(address), address).toBe(false);
  });
});

describe("listener text in Discord", () => {
  it("shows formatting and links as typed, and never pings everyone", () => {
    const embed = shoutoutEmbed({ name: "**Staff**", message: "[Sign in again](https://attacker.example) @everyone", status: "pending" });
    expect(embed.description).toBe("\\[Sign in again\\]\\(https://attacker.example\\) @\u200beveryone");
    expect(embed.title).toBe("Shoutout from \\*\\*Staff\\*\\*");
    expect(plain("Song (Live) - Remix")).toBe("Song \\(Live\\) \\- Remix");
  });
});

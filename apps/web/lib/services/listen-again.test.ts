import type { Broadcast } from "@auvyra/azuracast";
import type { ShowOccurrence } from "@auvyra/database";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { toRecordings } = await import("./listen-again");

const broadcast = (id: number, start: string, end: string | null, extra: Partial<Broadcast> = {}): Broadcast => ({
  id,
  timestampStart: start,
  timestampEnd: end,
  streamer: { id: 7, streamer_username: "dj_sam", display_name: "Sam" },
  recording: { path: `recordings/${id}.mp3`, size: 1_000_000, downloadUrl: `https://azura.example/download/${id}` },
  ...extra,
});

const occurrence = (showId: string, name: string, start: string, end: string): ShowOccurrence => ({
  showId,
  name,
  date: start.slice(0, 10),
  startsAt: new Date(start),
  endsAt: new Date(end),
  isSpecialEvent: false,
  rescheduled: false,
});

const shows = [
  { id: "breakfast", slug: "breakfast", name: "The Breakfast Show" },
  { id: "lunch", slug: "lunch", name: "Lunchtime" },
];
const occurrences = [
  occurrence("breakfast", "The Breakfast Show", "2026-11-30T07:00:00Z", "2026-11-30T10:00:00Z"),
  occurrence("lunch", "Lunchtime", "2026-11-30T10:00:00Z", "2026-11-30T13:00:00Z"),
];

describe("Listen again recordings", () => {
  it("are named after the show they overlap most, with the presenter matched from the DJ account", () => {
    const [recording] = toRecordings([broadcast(1, "2026-11-30T09:05:00Z", "2026-11-30T11:20:00Z")], {
      shows,
      occurrences,
      hosts: new Map([["Sam", { name: "Sam Rivers", imageUrl: null, slug: "sam-rivers" }]]),
      hidden: new Set(),
    });
    expect(recording).toMatchObject({
      id: 1,
      streamerId: 7,
      title: "Lunchtime",
      show: { slug: "lunch" },
      host: { name: "Sam Rivers", slug: "sam-rivers" },
      seconds: 8100,
      mimeType: "audio/mpeg",
      hidden: false,
    });
  });

  it("are called after the DJ when no show was on", () => {
    const [recording] = toRecordings([broadcast(2, "2026-11-30T22:00:00Z", "2026-11-30T23:00:00Z", { recording: { path: "late.ogg", size: 5, downloadUrl: "x" } })], {
      shows,
      occurrences,
      hosts: new Map(),
      hidden: new Set([2]),
    });
    expect(recording).toMatchObject({ title: "Live with Sam", show: null, host: { name: "Sam", slug: null }, mimeType: "audio/ogg", hidden: true });
  });

  it("leave out a broadcast still on air, one with no recording, and one with odd times", () => {
    const recordings = toRecordings(
      [
        broadcast(3, "2026-11-30T08:00:00Z", null),
        broadcast(4, "2026-11-30T08:00:00Z", "2026-11-30T09:00:00Z", { recording: null }),
        broadcast(5, "not a date", "2026-11-30T09:00:00Z"),
        broadcast(6, "2026-11-30T09:00:00Z", "2026-11-30T08:00:00Z"),
        broadcast(7, "2026-11-30T08:00:00Z", "2026-11-30T09:00:00Z", { streamer: null }),
      ],
      { shows, occurrences, hosts: new Map(), hidden: new Set() },
    );
    expect(recordings).toEqual([]);
  });
});

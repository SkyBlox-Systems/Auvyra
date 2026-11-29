import { describe, expect, it } from "vitest";
import { expandShow, expandShows } from "./schedule";
import { showSchema, type Show } from "./schemas";

function makeShow(overrides: Partial<Show> = {}): Show {
  return showSchema.parse({
    id: "00000000-0000-4000-8000-000000000001",
    stationId: "00000000-0000-4000-8000-000000000002",
    name: "Late Shift",
    slug: "late-shift",
    description: "",
    artworkUrl: null,
    presenterIds: [],
    timezone: "Europe/London",
    startDate: "2026-03-02",
    startTime: "20:00",
    durationMinutes: 120,
    recurrence: { frequency: "weekly", daysOfWeek: [1], until: null },
    exceptions: [],
    isSpecialEvent: false,
    status: "active",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });
}

const utc = (value: string) => new Date(value);

describe("expandShow", () => {
  it("keeps local wall-clock time across a daylight-saving change", () => {
    const [before, after] = expandShow(makeShow(), utc("2026-03-23T00:00:00Z"), utc("2026-04-01T00:00:00Z"));
    // British Summer Time began on 29 March 2026.
    expect(before?.startsAt.toISOString()).toBe("2026-03-23T20:00:00.000Z");
    expect(after?.startsAt.toISOString()).toBe("2026-03-30T19:00:00.000Z");
  });

  it("omits cancelled occurrences and applies reschedules", () => {
    const show = makeShow({
      exceptions: [
        { date: "2026-03-02", type: "cancelled", startTime: null, durationMinutes: null, note: null },
        { date: "2026-03-09", type: "rescheduled", startTime: "21:30", durationMinutes: 30, note: null },
      ],
    });
    const occurrences = expandShow(show, utc("2026-03-01T00:00:00Z"), utc("2026-03-15T00:00:00Z"));
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0]).toMatchObject({ date: "2026-03-09", rescheduled: true });
    expect(occurrences[0]?.startsAt.toISOString()).toBe("2026-03-09T21:30:00.000Z");
    expect(occurrences[0]?.endsAt.toISOString()).toBe("2026-03-09T22:00:00.000Z");
  });

  it("includes an occurrence already on air when the window opens", () => {
    const show = makeShow({ startTime: "23:00" });
    const occurrences = expandShow(show, utc("2026-03-03T00:30:00Z"), utc("2026-03-03T02:00:00Z"));
    expect(occurrences.map((occurrence) => occurrence.date)).toEqual(["2026-03-02"]);
  });

  it("respects the start date and recurrence end", () => {
    const show = makeShow({ recurrence: { frequency: "weekly", daysOfWeek: [1], until: "2026-03-09" } });
    const occurrences = expandShow(show, utc("2026-01-01T00:00:00Z"), utc("2026-06-01T00:00:00Z"));
    expect(occurrences.map((occurrence) => occurrence.date)).toEqual(["2026-03-02", "2026-03-09"]);
  });

  it("expands one-off shows only inside the window", () => {
    const show = makeShow({ recurrence: { frequency: "none", daysOfWeek: [], until: null } });
    expect(expandShow(show, utc("2026-03-02T00:00:00Z"), utc("2026-03-03T00:00:00Z"))).toHaveLength(1);
    expect(expandShow(show, utc("2026-03-04T00:00:00Z"), utc("2026-03-05T00:00:00Z"))).toHaveLength(0);
  });

  it("does not depend on the server's time zone for the weekday", () => {
    const show = makeShow({ timezone: "Pacific/Auckland", startTime: "06:00", startDate: "2026-03-02" });
    const [occurrence] = expandShow(show, utc("2026-03-01T00:00:00Z"), utc("2026-03-02T00:00:00Z"));
    // 06:00 Monday in Auckland (UTC+13) is 17:00 on the preceding Sunday in UTC.
    expect(occurrence?.startsAt.toISOString()).toBe("2026-03-01T17:00:00.000Z");
  });
});

describe("expandShows", () => {
  it("sorts every show chronologically", () => {
    const early = makeShow({ name: "Early", startTime: "06:00" });
    const late = makeShow({ name: "Late", startTime: "22:00" });
    const names = expandShows([late, early], utc("2026-03-02T00:00:00Z"), utc("2026-03-03T00:00:00Z"))
      .map((occurrence) => occurrence.name);
    expect(names).toEqual(["Early", "Late"]);
  });
});

import { describe, expect, it } from "vitest";
import { buildCalendar } from "./ics";

describe("calendar files", () => {
  it("never lets text start a new line of the file, whatever line ending it has", () => {
    const calendar = buildCalendar("Test FM", [
      { uid: "1", title: "Late\rshow\r\nwith\nKit", startsAt: new Date("2030-01-01T22:00:00Z"), endsAt: new Date("2030-01-01T23:00:00Z") },
    ]);
    expect(calendar).toContain("SUMMARY:Late\\nshow\\nwith\\nKit");
    expect(calendar.split("\r\n").every((line) => !line.includes("\r"))).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { maintenanceStatus, systemConfigSchema } from "./system-config";

const now = new Date("2026-11-03T12:00:00.000Z");
const maintenance = (patch: Record<string, unknown>) => systemConfigSchema.parse({ maintenance: { enabled: true, ...patch } }).maintenance;

describe("maintenance mode", () => {
  it("reads settings saved before the schedule existed, and keeps the radio playing", () => {
    const old = systemConfigSchema.parse({ maintenance: { enabled: true, message: "Back soon" } }).maintenance;
    expect(old).toEqual({ enabled: true, message: "Back soon", startsAt: "", endsAt: "", keepPlayer: true });
    expect(maintenanceStatus(old, now)).toBe("on");
  });

  it("is off when switched off, whatever the schedule says", () => {
    expect(maintenanceStatus(maintenance({ enabled: false, startsAt: "2026-11-03T11:00:00.000Z" }), now)).toBe("off");
  });

  it("waits for its start, and reopens the site by itself at its end", () => {
    expect(maintenanceStatus(maintenance({ startsAt: "2026-11-03T13:00:00.000Z" }), now)).toBe("scheduled");
    expect(maintenanceStatus(maintenance({ startsAt: "2026-11-03T11:00:00.000Z", endsAt: "2026-11-03T13:00:00.000Z" }), now)).toBe("on");
    expect(maintenanceStatus(maintenance({ endsAt: "2026-11-03T12:00:00.000Z" }), now)).toBe("ended");
  });

  it("refuses an end before the start", () => {
    const result = systemConfigSchema.safeParse({ maintenance: { enabled: true, startsAt: "2026-11-03T13:00:00.000Z", endsAt: "2026-11-03T12:00:00.000Z" } });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["maintenance", "endsAt"]);
  });

  it("refuses a time that is not a full date and time", () => {
    expect(systemConfigSchema.safeParse({ maintenance: { startsAt: "tomorrow" } }).success).toBe(false);
  });
});

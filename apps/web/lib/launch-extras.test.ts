import { describe, expect, it } from "vitest";
import { announcementInput, announcementStatus, showingNow, type Announcement } from "./announcements";
import { contrastRatio } from "./branding";
import { summarizeConnected } from "./listener-insights";
import { countdownText, daysUntilChristmas, SEASONAL_SCHEMES, seasonalColours, seasonalSchema, seasonalStatus } from "./seasonal";
import { backupSettingsSchema, isBackupDue, isBackupName } from "./services/backups";

const at = (iso: string) => new Date(iso);

describe("seasonal theme", () => {
  it("is off by default, and every part can be switched by itself", () => {
    const defaults = seasonalSchema.parse({});
    expect(defaults).toMatchObject({ enabled: false, snow: { enabled: true, amount: 40 }, colours: { scheme: "classic" }, decorations: { lights: true, hat: true, cardSnow: false }, countdown: true });
    expect(seasonalSchema.parse({ snow: { enabled: false } }).snow).toEqual({ enabled: false, amount: 40 });
    expect(seasonalSchema.safeParse({ snow: { amount: 500 } }).success).toBe(false);
    expect(seasonalSchema.safeParse({ startsAt: "2026-12-10T00:00:00Z", endsAt: "2026-12-01T00:00:00Z" }).success).toBe(false);
  });

  it("only counts between its dates, so it comes down by itself", () => {
    const season = { enabled: true, startsAt: "2026-12-01T00:00:00Z", endsAt: "2027-01-06T00:00:00Z" };
    expect(seasonalStatus(season, at("2026-11-30T23:59:00Z"))).toBe("scheduled");
    expect(seasonalStatus(season, at("2026-12-25T12:00:00Z"))).toBe("on");
    expect(seasonalStatus(season, at("2027-01-06T00:00:00Z"))).toBe("ended");
    expect(seasonalStatus({ ...season, enabled: false }, at("2026-12-25T12:00:00Z"))).toBe("off");
    expect(seasonalStatus({ enabled: true, startsAt: "", endsAt: "" })).toBe("on");
  });

  it("counts the days where the station is, not where the server is", () => {
    // 23:30 on Christmas Eve in London is already Christmas Day in Sydney.
    const moment = at("2026-12-24T23:30:00Z");
    expect(daysUntilChristmas(moment, "Europe/London")).toBe(1);
    expect(daysUntilChristmas(moment, "Australia/Sydney")).toBe(0);
    expect(daysUntilChristmas(at("2026-11-23T12:00:00Z"), "Europe/London")).toBe(32);
    expect(daysUntilChristmas(at("2026-12-26T12:00:00Z"), "Europe/London")).toBeNull();
    expect(daysUntilChristmas(moment, "Not/AZone")).toBe(1);
    expect(countdownText(0)).toBe("Merry Christmas!");
    expect(countdownText(32)).toBe("32 days until Christmas");
  });

  it("picks festive colours that can be read on dark and light sites", () => {
    for (const scheme of Object.keys(SEASONAL_SCHEMES) as (keyof typeof SEASONAL_SCHEMES)[]) {
      for (const background of ["#09090f", "#ffffff", "#faf5ec", "#0f172a"]) {
        const colours = seasonalColours(scheme, background) as Record<string, string>;
        expect(contrastRatio(colours["--primary"]!, background), `${scheme} primary on ${background}`).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(colours["--secondary"]!, background), `${scheme} accent on ${background}`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(colours["--primary"]!, colours["--primary-foreground"]!), `${scheme} button text`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("scheduled announcements", () => {
  const make = (patch: Partial<Announcement>): Announcement => ({ id: "a", text: "Hello", href: "", audience: "visitors", startsAt: "", endsAt: "", ...patch });

  it("shows each one only inside its times, to its own audience", () => {
    const now = at("2026-12-10T12:00:00Z");
    const list = [
      make({ id: "always" }),
      make({ id: "later", startsAt: "2026-12-11T00:00:00Z" }),
      make({ id: "over", endsAt: "2026-12-10T11:00:00Z" }),
      make({ id: "team", audience: "team", startsAt: "2026-12-10T00:00:00Z", endsAt: "2026-12-11T00:00:00Z" }),
    ];
    expect(showingNow(list, "visitors", now).map((item) => item.id)).toEqual(["always"]);
    expect(showingNow(list, "team", now).map((item) => item.id)).toEqual(["team"]);
    expect(announcementStatus(list[1]!, now)).toBe("scheduled");
    expect(announcementStatus(list[2]!, now)).toBe("finished");
  });

  it("refuses unsafe links and times the wrong way round", () => {
    expect(announcementInput.safeParse({ text: "Sale", href: "javascript:alert(1)" }).success).toBe(false);
    expect(announcementInput.safeParse({ text: "Sale", href: "//evil.example" }).success).toBe(false);
    expect(announcementInput.safeParse({ text: "Sale", href: "/events" }).success).toBe(true);
    expect(announcementInput.safeParse({ text: "", href: "" }).success).toBe(false);
    expect(announcementInput.safeParse({ text: "Sale", startsAt: "2026-12-10T00:00:00Z", endsAt: "2026-12-09T00:00:00Z" }).success).toBe(false);
  });
});

describe("nightly backups", () => {
  const settings = backupSettingsSchema.parse({ enabled: true, hour: 3 });

  it("runs once a day, after the chosen hour in the station's own time", () => {
    // 02:30 in London in winter: not yet.
    expect(isBackupDue(settings, "", at("2026-12-10T02:30:00Z"), "Europe/London")).toBe(false);
    expect(isBackupDue(settings, "", at("2026-12-10T03:05:00Z"), "Europe/London")).toBe(true);
    expect(isBackupDue(settings, "2026-12-10", at("2026-12-10T09:00:00Z"), "Europe/London")).toBe(false);
    expect(isBackupDue(settings, "2026-12-09", at("2026-12-10T09:00:00Z"), "Europe/London")).toBe(true);
    // 03:05 UTC is still the evening before in Los Angeles, where yesterday's backup is done.
    expect(isBackupDue(settings, "2026-12-09", at("2026-12-10T03:05:00Z"), "America/Los_Angeles")).toBe(false);
    expect(isBackupDue({ ...settings, enabled: false }, "", at("2026-12-10T09:00:00Z"), "Europe/London")).toBe(false);
  });

  it("only ever accepts the exact file names it writes, for the station asking", () => {
    expect(isBackupName("auvyra-backup-abc123-20261210-030500.json", "abc-123")).toBe(true);
    expect(isBackupName("auvyra-backup-other-20261210-030500.json", "abc-123")).toBe(false);
    expect(isBackupName("../auvyra-backup-abc123-20261210-030500.json", "abc-123")).toBe(false);
    expect(isBackupName("auvyra-backup-abc123-20261210-030500.json/../../.env", "abc-123")).toBe(false);
    expect(isBackupName("auvyra-backup-abc123-20261210-030500.json.part", "abc-123")).toBe(false);
  });
});

describe("listener insights", () => {
  it("counts countries, places and devices, leaving out bots and exact positions", () => {
    const insights = summarizeConnected([
      { connected_time: 60, user_agent: "Mozilla/5.0 (Windows NT 10.0)", device: { is_browser: true, is_mobile: false, is_bot: false, client: "Chrome 140", browser_family: "Chrome", os_family: "Windows" }, location: { city: "Leeds", region: null, country: "GB", description: null, lat: 53.8008, lon: -1.5491 } },
      { connected_time: 60, user_agent: "Mozilla/5.0 (iPhone)", device: { is_browser: true, is_mobile: true, is_bot: false, client: "Safari", browser_family: "Safari", os_family: "iOS" }, location: { city: "Leeds", region: null, country: "GB", description: null, lat: 53.79, lon: -1.56 } },
      { connected_time: 60, user_agent: "VLC/3.0.20 LibVLC/3.0.20", device: null, location: { city: "Austin", region: null, country: "US", description: null, lat: 30.2672, lon: -97.7431 } },
      { connected_time: 60, user_agent: "Googlebot", device: { is_bot: true }, location: { country: "US" } },
      { connected_time: 60, user_agent: null, device: null, location: null },
    ]);
    expect(insights.total).toBe(4);
    expect(insights.located).toBe(3);
    expect(insights.countries).toEqual([
      { key: "GB", label: "United Kingdom", value: 2 },
      { key: "US", label: "United States", value: 1 },
    ]);
    expect(insights.places[0]).toEqual({ lat: 54, lon: -1.5, label: "Leeds, United Kingdom", listeners: 2 });
    expect(insights.devices).toEqual([
      { key: "Radio apps, speakers and players", label: "Radio apps, speakers and players", value: 2 },
      { key: "Computers", label: "Computers", value: 1 },
      { key: "Phones and tablets", label: "Phones and tablets", value: 1 },
    ]);
    expect(JSON.stringify(insights)).not.toContain("53.8008");
  });

  it("copes with a station nobody is listening to", () => {
    expect(summarizeConnected([])).toMatchObject({ total: 0, located: 0, countries: [], places: [] });
  });
});

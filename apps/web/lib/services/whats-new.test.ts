import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./updates", () => ({
  currentVersion: "1.1.0",
  compareVersions: (a: string, b: string) => {
    const [x, y] = [a, b].map((version) => version.split(".").map(Number));
    for (let index = 0; index < 3; index += 1) if (x![index] !== y![index]) return x![index]! - y![index]!;
    return 0;
  },
}));
const { markWhatsNewSeen, unseenUpdate } = await import("./whats-new");

/** Just the settings the notice uses. */
function fakeDb() {
  const saved = new Map<string, unknown>();
  return {
    saved,
    db: {
      settings: {
        get: async (scope: string, key: string) => (saved.has(`${scope}/${key}`) ? { value: saved.get(`${scope}/${key}`) } : null),
        set: async (scope: string, key: string, value: unknown) => void saved.set(`${scope}/${key}`, value),
      },
    } as never,
  };
}

describe("the notice that Auvyra was updated", () => {
  const user = { id: "u1" };

  it("doesn't tell someone new about an update from before they arrived", async () => {
    const { db, saved } = fakeDb();
    expect(await unseenUpdate(db, user)).toBeNull();
    expect(saved.get("user:u1/whatsNew.seen")).toBe("1.1.0");
  });

  it("tells someone who last saw an older version, until they've seen it", async () => {
    const { db, saved } = fakeDb();
    saved.set("user:u1/whatsNew.seen", "1.0.0");
    expect(await unseenUpdate(db, user)).toBe("1.1.0");
    await markWhatsNewSeen(db, user);
    expect(await unseenUpdate(db, user)).toBeNull();
  });

  it("says nothing after going back to an older version", async () => {
    const { db, saved } = fakeDb();
    saved.set("user:u1/whatsNew.seen", "1.2.0");
    expect(await unseenUpdate(db, user)).toBeNull();
  });
});

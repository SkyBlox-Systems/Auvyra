import { describe, expect, it, vi } from "vitest";

vi.mock("../db", () => ({ getDb: async () => null }));
const { matchLiveHost, sameName } = await import("./live-host");

const presenter = (id: string, name: string, extra: Partial<{ photoUrl: string | null; status: "active" | "hiatus" | "inactive"; userId: string | null }> = {}) => ({
  id,
  name,
  slug: name.toLowerCase().replace(/\s+/g, "-"),
  photoUrl: `https://radio.example.com/media/${id}.webp`,
  status: "active" as const,
  userId: null,
  ...extra,
});

const ana = presenter("p1", "Ana Reyes", { userId: "u1" });
const mei = presenter("p2", "Mei Lin");
const sources = {
  presenters: [ana, mei],
  djNames: { p2: ["meimei", "Late Shift"] },
  accounts: [{ userId: "u1", name: "Ana R", username: "auvyra-ana-r-1a2b3c" }],
};

describe("who is live", () => {
  it("finds the presenter linked to the DJ name, ignoring case and spacing", () => {
    expect(matchLiveHost("  LATE   shift ", null, sources)).toEqual({ name: "Mei Lin", imageUrl: "https://radio.example.com/media/p2.webp", slug: "mei-lin" });
  });

  it("finds the presenter linked to the login an Auvyra Live account was made for", () => {
    expect(matchLiveHost("Ana R", null, sources)?.name).toBe("Ana Reyes");
    expect(matchLiveHost("auvyra-ana-r-1a2b3c", null, sources)?.name).toBe("Ana Reyes");
  });

  it("finds a presenter with the same name, accents aside", () => {
    expect(sameName("Ána  Reyes")).toBe(sameName("ana reyes"));
    expect(matchLiveHost("ana reyes", null, sources)?.slug).toBe("ana-reyes");
  });

  it("uses AzuraCast's art for the DJ when the presenter has no photo, or nobody matches", () => {
    const art = "https://stream.example.com/art/dj.jpg";
    expect(matchLiveHost("Mei Lin", art, { ...sources, presenters: [{ ...mei, photoUrl: null }] })?.imageUrl).toBe(art);
    expect(matchLiveHost("Someone New", art, sources)).toEqual({ name: "Someone New", imageUrl: art, slug: null });
  });

  it("knows nobody when nothing matches and there's no art, and skips inactive presenters", () => {
    expect(matchLiveHost("Someone New", null, sources)).toBeNull();
    expect(matchLiveHost("", null, sources)).toBeNull();
    expect(matchLiveHost("meimei", null, { ...sources, presenters: [ana, { ...mei, status: "inactive" }] })).toBeNull();
  });
});

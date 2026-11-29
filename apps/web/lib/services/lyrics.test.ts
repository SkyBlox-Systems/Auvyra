import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { lookUpLyrics, plainTitle, resetLyrics } = await import("./lyrics");

type Fetcher = (url: string) => Promise<Response>;

describe("looking up lyrics", () => {
  beforeEach(() => resetLyrics());

  it("tidies a title the way LRCLIB knows it", () => {
    expect(plainTitle("Do They Know It's Christmas? - 1984 Version")).toBe("Do They Know It's Christmas?");
    expect(plainTitle("Bohemian Rhapsody - Remastered 2011")).toBe("Bohemian Rhapsody");
    expect(plainTitle("Song (feat. Someone)")).toBe("Song");
    expect(plainTitle("Santa Claus Is Comin' to Town - Live at C.W. Post College, Greenvale, NY - December 1975")).toBe("Santa Claus Is Comin' to Town");
    expect(plainTitle("Song [Radio Edit]")).toBe("Song");
    // Brackets and dashes that are part of the name stay.
    expect(plainTitle("(I Can't Get No) Satisfaction")).toBe("(I Can't Get No) Satisfaction");
    expect(plainTitle("Ob-La-Di, Ob-La-Da")).toBe("Ob-La-Di, Ob-La-Da");
    expect(plainTitle("Love - Lost")).toBe("Love - Lost");
  });

  it("tries the title as written, then tidied, and takes the version closest in length", async () => {
    const asked: string[] = [];
    const fetcher: Fetcher = async (url) => {
      asked.push(new URL(url).searchParams.get("track_name")!);
      if (new URL(url).searchParams.get("track_name")!.includes("1984")) return Response.json([]);
      return Response.json([
        { trackName: "Do They Know It's Christmas?", duration: 400, plainLyrics: "A much longer mix" },
        { trackName: "Do They Know It's Christmas?", duration: 222, plainLyrics: "It's Christmas time\nThere's no need to be afraid" },
      ]);
    };
    const found = await lookUpLyrics("Band Aid", "Do They Know It's Christmas? - 1984 Version", 223, fetcher);
    expect(found).toEqual({ text: "It's Christmas time\nThere's no need to be afraid", lines: null, instrumental: false });
    expect(asked).toEqual(["Do They Know It's Christmas? - 1984 Version", "Do They Know It's Christmas?"]);
  });

  it("remembers what it found and what it didn't, and shares one lookup between listeners", async () => {
    let calls = 0;
    const fetcher: Fetcher = async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return Response.json([{ duration: 180, plainLyrics: "Words" }]);
    };
    const together = await Promise.all(Array.from({ length: 10 }, () => lookUpLyrics("Artist", "Song", 180, fetcher)));
    expect(together.every((found) => found?.text === "Words")).toBe(true);
    expect(calls).toBe(1);
    await lookUpLyrics("Artist", "Song", 180, fetcher);
    expect(calls).toBe(1);
  });

  it("keeps the timings from a recording of the same length, and drops them from one that isn't", async () => {
    const synced = "[00:01.00] Just hear those sleigh bells\n[00:04.50] jingling\n[00:08.00]";
    const close = await lookUpLyrics("The Ronettes", "Sleigh Ride", 180, async () => Response.json([{ duration: 181, plainLyrics: "Just hear those sleigh bells\njingling", syncedLyrics: synced }]));
    expect(close?.lines).toEqual([
      { at: 1, text: "Just hear those sleigh bells" },
      { at: 4.5, text: "jingling" },
      { at: 8, text: "" },
    ]);
    const longer = await lookUpLyrics("Someone", "Sleigh Ride", 180, async () => Response.json([{ duration: 190, plainLyrics: "Words", syncedLyrics: synced }]));
    expect(longer).toMatchObject({ text: "Words", lines: null });
  });

  it("uses synced lyrics without their timings, knows an instrumental, and gives up quietly when LRCLIB is down", async () => {
    const synced = await lookUpLyrics("A", "B", 100, async () => Response.json([{ duration: 100, syncedLyrics: "[00:12.34] First line\n[00:15.00]Second line" }]));
    expect(synced?.text).toBe("First line\nSecond line");
    expect(await lookUpLyrics("C", "D", 100, async () => Response.json([{ duration: 101, instrumental: true }]))).toEqual({ text: "", lines: null, instrumental: true });
    expect(await lookUpLyrics("E", "F", 100, async () => new Response("", { status: 503 }))).toBeNull();
    expect(await lookUpLyrics("G", "H", 100, async () => Promise.reject(new Error("offline")))).toBeNull();
    // Only a different recording, far longer: not this song's words.
    expect(await lookUpLyrics("I", "J", 200, async () => Response.json([{ duration: 400, plainLyrics: "Other" }]))).toBeNull();
    expect(await lookUpLyrics("", "Song", 100, async () => Response.json([]))).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { isLrc, lineAt, parseLrc } from "./lyrics-lines";

describe("timed lyrics", () => {
  it("reads LRC, including lines sung twice and gaps, and skips the tags", () => {
    const lines = parseLrc("[ar:The Ronettes]\n[ti:Sleigh Ride]\n[00:12.34] Just hear those sleigh bells\n[01:00.5][00:20.00]Ring-a-ling\n[00:30.00]\nnot a timed line");
    expect(lines).toEqual([
      { at: 12.34, text: "Just hear those sleigh bells" },
      { at: 20, text: "Ring-a-ling" },
      { at: 30, text: "" },
      { at: 60.5, text: "Ring-a-ling" },
    ]);
    expect(isLrc("[00:01.00] words")).toBe(true);
    expect(isLrc("Just plain words\n[Chorus]")).toBe(false);
  });

  it("finds the line being sung", () => {
    const lines = parseLrc("[00:10.00] One\n[00:20.00] Two\n[00:30.00] Three");
    expect(lineAt(lines, 5)).toBe(-1);
    expect(lineAt(lines, 10)).toBe(0);
    expect(lineAt(lines, 25)).toBe(1);
    expect(lineAt(lines, 999)).toBe(2);
    expect(lineAt([], 10)).toBe(-1);
  });
});

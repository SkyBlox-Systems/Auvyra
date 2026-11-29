import { describe, expect, it } from "vitest";
import { deskOptionsSchema } from "./options";
import { clock, meterFall, crossfade, duckingGain, faderDecibels, faderGain, fromDecibels, holdVoice, meterPosition, shouldStartNext, titleFromFile, toDecibels } from "./math";

describe("what a station can change about the desk", () => {
  it("starts with everything on and every choice left to the presenter", () => {
    expect(deskOptionsSchema.parse({})).toEqual({ secondMic: true, computerSound: true, decks: true, jingles: true, recording: true, stationPanel: true, bitrate: 0, trackNames: "choose", branding: true, notice: "" });
  });

  it("only takes the sound qualities the app can send, and a note of a sensible length", () => {
    expect(deskOptionsSchema.parse({ bitrate: 320, decks: false }).bitrate).toBe(320);
    expect(deskOptionsSchema.safeParse({ bitrate: 999 }).success).toBe(false);
    expect(deskOptionsSchema.safeParse({ trackNames: "sometimes" }).success).toBe(false);
    expect(deskOptionsSchema.safeParse({ notice: "x".repeat(301) }).success).toBe(false);
    expect(deskOptionsSchema.parse({ notice: "  Studio phone: 0113 496 0000  " }).notice).toBe("Studio phone: 0113 496 0000");
  });
});

describe("the desk's sums", () => {
  it("reads levels in decibels, with silence as a number and not minus infinity", () => {
    expect(toDecibels(1)).toBeCloseTo(0);
    expect(toDecibels(0.5)).toBeCloseTo(-6.02, 1);
    expect(toDecibels(0)).toBe(-100);
    expect(fromDecibels(-6)).toBeCloseTo(0.501, 2);
    expect(meterPosition(0)).toBe(100);
    expect(meterPosition(-30)).toBe(50);
    expect(meterPosition(-100)).toBe(0);
    expect(meterPosition(6)).toBe(100);
  });

  it("lets a meter jump up at once and fall back steadily", () => {
    expect(meterFall(-40, -6, 70)).toBe(-6);
    expect(meterFall(-6, -100, 500)).toBeCloseTo(-19);
    expect(meterFall(-6, -10, 1000)).toBe(-10);
    expect(meterFall(-99, -100, 5000)).toBe(-100);
  });

  it("gives a fader unity at three quarters, 10 dB more at the top and nothing at the bottom", () => {
    expect(faderGain(75)).toBeCloseTo(1);
    expect(faderGain(100)).toBeCloseTo(fromDecibels(10));
    expect(faderGain(25)).toBeCloseTo(fromDecibels(-30));
    expect(faderGain(0)).toBe(0);
    expect(faderGain(500)).toBeCloseTo(faderGain(100));
    // Always louder as it goes up, with no step where two parts of the curve meet.
    for (let position = 1; position <= 100; position += 1) expect(faderGain(position)).toBeGreaterThan(faderGain(position - 1));
    expect(faderDecibels(75)).toBe("0.0 dB");
    expect(faderDecibels(100)).toBe("+10.0 dB");
    expect(faderDecibels(0)).toBe("off");
  });

  it("keeps the music as loud in the middle of a crossfade as at either end", () => {
    expect(crossfade(-1)).toEqual({ a: 1, b: expect.closeTo(0, 5) });
    expect(crossfade(1).b).toBeCloseTo(1);
    expect(crossfade(1).a).toBeCloseTo(0);
    for (const position of [-1, -0.5, 0, 0.3, 1]) {
      const { a, b } = crossfade(position);
      expect(a * a + b * b).toBeCloseTo(1);
    }
    expect(crossfade(9)).toEqual(crossfade(1));
  });

  it("turns the music down while someone talks, and holds it down between their words", () => {
    expect(duckingGain(false, 12)).toBe(1);
    expect(duckingGain(true, 12)).toBeCloseTo(0.251, 2);
    expect(duckingGain(true, 0)).toBe(1);
    // A word at one second holds the music down until 1.7 seconds, through the gap that follows.
    const held = holdVoice(-20, 1000, 0);
    expect(held).toBe(1700);
    expect(holdVoice(-60, 1300, held)).toBe(1700);
    expect(holdVoice(-60, 2000, held)).toBeLessThan(2000);
    // Room noise below the threshold never starts it.
    expect(holdVoice(-45, 1000, 0)).toBe(0);
  });

  it("starts the next track a crossfade before the end, but not on a clip too short to mix", () => {
    expect(shouldStartNext(170, 180, 6)).toBe(false);
    expect(shouldStartNext(174.5, 180, 6)).toBe(true);
    expect(shouldStartNext(5, 8, 6)).toBe(false);
    expect(shouldStartNext(10, Number.NaN, 6)).toBe(false);
    expect(shouldStartNext(10, Number.POSITIVE_INFINITY, 6)).toBe(false);
  });

  it("makes a track name from a file name, and a clock from seconds", () => {
    expect(titleFromFile("03 - Daft Punk - Around the World.mp3")).toBe("Daft Punk - Around the World");
    expect(titleFromFile("station_ident_final.wav")).toBe("station ident final");
    expect(titleFromFile("1999.flac")).toBe("1999");
    expect(titleFromFile(`${"a".repeat(300)}.mp3`)).toHaveLength(120);
    expect(clock(0)).toBe("0:00");
    expect(clock(75.9)).toBe("1:15");
    expect(clock(3723)).toBe("1:02:03");
    expect(clock(-5)).toBe("0:00");
  });
});

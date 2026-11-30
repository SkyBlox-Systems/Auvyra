import { describe, expect, it } from "vitest";
import { fill, LANGUAGE_CODES, translate, translator } from "./languages";
import { MESSAGES } from "./messages";
import { websitePhrases } from "./phrases";

const phrases = websitePhrases();
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe("the public website's translations", () => {
  it("finds the website's phrases", () => {
    // A rough floor, so a broken search can't pass as "nothing to translate".
    expect(phrases.length).toBeGreaterThan(400);
    expect(phrases).toContain("Listen live");
    expect(phrases).toContain("{count} listening now");
    expect(phrases).not.toContain("Spotify");
  });

  for (const language of LANGUAGE_CODES.filter((code) => code !== "en")) {
    describe(language, () => {
      const messages = MESSAGES[language];

      it("has every phrase the website shows, and none it no longer does", () => {
        expect(phrases.filter((phrase) => !(phrase in messages))).toEqual([]);
        expect(Object.keys(messages).filter((phrase) => !phrases.includes(phrase))).toEqual([]);
      });

      it("keeps each phrase's placeholders, and leaves nothing empty", () => {
        const wrong = Object.entries(messages).filter(([english, translation]) => !translation.trim() || placeholders(english).join() !== placeholders(translation).join());
        expect(wrong).toEqual([]);
      });
    });
  }
});

describe("translating", () => {
  it("falls back to English, and fills in values", () => {
    const t = translator({ "Hello, {name}": "Hola, {name}" });
    expect(t("Hello, {name}", { name: "Kit" })).toBe("Hola, Kit");
    expect(t("Not translated")).toBe("Not translated");
    expect(translate({}, "{count} listening now", { count: 3 })).toBe("3 listening now");
    expect(fill("Left as it is: {missing}", { other: 1 })).toBe("Left as it is: {missing}");
  });
});

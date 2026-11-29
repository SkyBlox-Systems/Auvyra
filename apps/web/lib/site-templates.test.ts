import { describe, expect, it } from "vitest";
import { contrastRatio, THEMES } from "./branding";
import { DEFAULT_BLOCK_STYLE, normalizeSections, siteConfigSchema, type BuilderValues } from "./site-config";
import { applyTemplate, SITE_TEMPLATES } from "./site-templates";

const current = (): BuilderValues => ({
  ...siteConfigSchema.parse({}),
  homepage: normalizeSections([{ id: "mine", enabled: true, title: "", hideOn: "none", showFrom: "", showUntil: "", block: { type: "text", style: DEFAULT_BLOCK_STYLE, heading: "Ours", body: "" } }]),
  logoUrl: "https://example.com/logo.png",
  faviconUrl: "",
  primaryColor: "#112233",
  accentColor: "#aabbcc",
  font: "auvyra",
  tagline: "Our own words",
});

describe.each(SITE_TEMPLATES)("the $label design", (template) => {
  const applied = applyTemplate(template, current());

  it("produces a valid site", () => {
    expect(siteConfigSchema.safeParse(applied).success).toBe(true);
  });

  it("has readable colors on its own theme", () => {
    const { background } = THEMES[template.fields.theme];
    expect(contrastRatio(template.fields.primaryColor, background)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(template.fields.accentColor, background)).toBeGreaterThanOrEqual(3);
  });

  it("keeps the station's own words and sections", () => {
    expect(applied).toMatchObject({ tagline: "Our own words", logoUrl: "https://example.com/logo.png" });
    expect(applied.homepage.find((section) => section.id === "mine")).toMatchObject({ enabled: true });
  });

  it("turns on only what it lists, in that order", () => {
    const listed = template.slots.map((slot) => (Array.isArray(slot) ? slot[0] : slot));
    const shown = applied.homepage.filter((section) => section.enabled && !section.block).map((section) => section.id);
    expect(shown).toEqual(listed);
  });
});

it("leaves nothing behind from an earlier design", () => {
  const [classic, club] = SITE_TEMPLATES;
  const back = applyTemplate(classic!, applyTemplate(club!, current()));
  expect(back.design).toMatchObject({ buttons: "rounded", pattern: "none", ticker: false, barStyle: "bars" });
});

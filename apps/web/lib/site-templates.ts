import type { ThemeKey } from "./branding";
import { normalizeSections, type BuilderValues, type DesignSettings, type HomepageSection, type HomepageSectionId, type SectionColumn } from "./site-config";

type Slot = HomepageSectionId | [HomepageSectionId, SectionColumn];

export interface SiteTemplate {
  id: string;
  label: string;
  description: string;
  fields: Pick<BuilderValues, "corners" | "font" | "primaryColor" | "accentColor" | "headerStyle"> & { theme: ThemeKey };
  design: Partial<DesignSettings>;
  slots: Slot[];
}

/**
 * Turns on the listed sections in this order and hides the rest. Anything a
 * station built itself stays, so choosing a template never loses work.
 */
function arrange(current: HomepageSection[], slots: Slot[]): HomepageSection[] {
  const chosen = slots.flatMap((slot) => {
    const [id, column] = Array.isArray(slot) ? slot : [slot, undefined];
    const section = current.find((item) => item.id === id);
    return section ? [{ ...section, enabled: true, column: column ?? section.column }] : [];
  });
  const ids = new Set(chosen.map((section) => section.id));
  const hidden = current.filter((section) => !section.block && !ids.has(section.id)).map((section) => ({ ...section, enabled: false }));
  return normalizeSections([...chosen, ...current.filter((section) => section.block), ...hidden]);
}

export function applyTemplate(template: SiteTemplate, current: BuilderValues): BuilderValues {
  return { ...current, ...template.fields, design: { ...current.design, ...BASE_DESIGN, ...template.design }, homepage: arrange(current.homepage, template.slots) };
}

/** Everything a template decides, so nothing is left over from the one before it. */
const BASE_DESIGN: Partial<DesignSettings> = {
  buttons: "rounded",
  cards: "outlined",
  headings: "rule",
  headingCase: "upper",
  width: "standard",
  density: "normal",
  headingFont: "",
  bodyFont: "",
  barStyle: "bars",
  barColor: "primary",
  pattern: "none",
  ticker: false,
  motion: true,
};

/** Every word stays the station's own. A template changes how the site looks and what it leads with. */
export const SITE_TEMPLATES: SiteTemplate[] = [
  {
    id: "classic",
    label: "Classic station",
    description: "Live player first, with the schedule and news alongside.",
    fields: { theme: "midnight", corners: "soft", font: "auvyra", primaryColor: "#8b5cf6", accentColor: "#22d3ee", headerStyle: "standard" },
    design: {},
    slots: ["hero", "next-show", "on-air", "featured", "news", "articles", "events", "presenters", "recently-played", "coming-up", "requests", "top-tracks", "poll", "shoutouts"],
  },
  {
    id: "club",
    label: "Club night",
    description: "Black, loud and full of motion, for dance and urban stations.",
    fields: { theme: "pitch", corners: "sharp", font: "poster", primaryColor: "#ec4899", accentColor: "#22d3ee", headerStyle: "standard" },
    design: { buttons: "pill", cards: "glass", headings: "filled", width: "wide", barStyle: "mirror", barColor: "gradient", pattern: "grid", ticker: true },
    slots: ["hero", "next-show", "on-air", "featured", "events", "competitions", "recently-played", "top-tracks", "requests", "shoutouts", "shoutout-wall"],
  },
  {
    id: "community",
    label: "Community radio",
    description: "Warm and welcoming, with people and local events up front.",
    fields: { theme: "sand", corners: "round", font: "geometric", primaryColor: "#c2410c", accentColor: "#0f766e", headerStyle: "centered" },
    design: { cards: "elevated", headings: "underline", headingCase: "normal", density: "airy" },
    slots: ["hero", "on-air", "events", "news", "presenters", "poll", "competitions", "coming-up", "shoutouts", "newsletter"],
  },
  {
    id: "newsroom",
    label: "News and talk",
    description: "Reads like a magazine, with stories leading the page.",
    fields: { theme: "snow", corners: "sharp", font: "magazine", primaryColor: "#b91c1c", accentColor: "#1d4ed8", headerStyle: "standard" },
    design: { cards: "flat", headings: "plain", headingCase: "normal", width: "wide" },
    slots: ["hero", "featured", "news", "articles", "on-air", ["coming-up", "sidebar"], ["recently-played", "sidebar"], ["newsletter", "sidebar"]],
  },
  {
    id: "minimal",
    label: "Minimal",
    description: "Quiet and uncluttered, for stations that let the music talk.",
    fields: { theme: "charcoal", corners: "sharp", font: "future", primaryColor: "#f4f4f5", accentColor: "#a1a1aa", headerStyle: "standard" },
    design: { buttons: "square", cards: "flat", headings: "plain", headingCase: "normal", density: "airy", barStyle: "thin", motion: false },
    slots: ["hero", "on-air", "recently-played", "news"],
  },
];

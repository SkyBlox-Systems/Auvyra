import type { Station } from "@auvyra/database";
import type { CSSProperties } from "react";

/**
 * Stations choose a key, never a font string, so stored data cannot place
 * arbitrary text into a style attribute.
 */
export const FONT_PRESETS = {
  auvyra: {
    label: "Modern",
    display: '"Bricolage Grotesque Variable", ui-sans-serif, system-ui, sans-serif',
    body: '"Instrument Sans Variable", ui-sans-serif, system-ui, sans-serif',
  },
  editorial: {
    label: "Editorial",
    display: 'Georgia, "Times New Roman", ui-serif, serif',
    body: '"Instrument Sans Variable", ui-sans-serif, system-ui, sans-serif',
  },
  technical: {
    label: "Technical",
    display: '"JetBrains Mono Variable", ui-monospace, monospace',
    body: '"Instrument Sans Variable", ui-sans-serif, system-ui, sans-serif',
  },
  system: {
    label: "System",
    display: "ui-sans-serif, system-ui, sans-serif",
    body: "ui-sans-serif, system-ui, sans-serif",
  },
  poster: {
    label: "Poster",
    display: '"Bebas Neue", "Oswald Variable", ui-sans-serif, sans-serif',
    body: '"Inter Variable", ui-sans-serif, system-ui, sans-serif',
  },
  broadcast: {
    label: "Broadcast",
    display: '"Oswald Variable", ui-sans-serif, sans-serif',
    body: '"Archivo Variable", ui-sans-serif, system-ui, sans-serif',
  },
  magazine: {
    label: "Magazine",
    display: '"Playfair Display Variable", Georgia, serif',
    body: '"Inter Variable", ui-sans-serif, system-ui, sans-serif',
  },
  geometric: {
    label: "Geometric",
    display: '"Outfit Variable", ui-sans-serif, system-ui, sans-serif',
    body: '"Outfit Variable", ui-sans-serif, system-ui, sans-serif',
  },
  future: {
    label: "Future",
    display: '"Space Grotesk Variable", ui-sans-serif, system-ui, sans-serif',
    body: '"Inter Variable", ui-sans-serif, system-ui, sans-serif',
  },
} as const;

export type FontPreset = keyof typeof FONT_PRESETS;

/** For mixing a heading font and a body font by hand. Keys only, as with presets. */
export const FONT_FAMILIES = {
  archivo: { label: "Archivo", stack: '"Archivo Variable", ui-sans-serif, system-ui, sans-serif' },
  bebas: { label: "Bebas Neue", stack: '"Bebas Neue", ui-sans-serif, sans-serif' },
  bricolage: { label: "Bricolage Grotesque", stack: '"Bricolage Grotesque Variable", ui-sans-serif, system-ui, sans-serif' },
  georgia: { label: "Georgia", stack: 'Georgia, "Times New Roman", ui-serif, serif' },
  instrument: { label: "Instrument Sans", stack: '"Instrument Sans Variable", ui-sans-serif, system-ui, sans-serif' },
  inter: { label: "Inter", stack: '"Inter Variable", ui-sans-serif, system-ui, sans-serif' },
  jetbrains: { label: "JetBrains Mono", stack: '"JetBrains Mono Variable", ui-monospace, monospace' },
  oswald: { label: "Oswald", stack: '"Oswald Variable", ui-sans-serif, sans-serif' },
  outfit: { label: "Outfit", stack: '"Outfit Variable", ui-sans-serif, system-ui, sans-serif' },
  playfair: { label: "Playfair Display", stack: '"Playfair Display Variable", Georgia, serif' },
  space: { label: "Space Grotesk", stack: '"Space Grotesk Variable", ui-sans-serif, system-ui, sans-serif' },
} as const;

export type FontFamilyKey = keyof typeof FONT_FAMILIES;

/** Full palettes. Stations pick a key, for the same reason as fonts, and for readable pairs. */
export const THEMES = {
  midnight: { label: "Midnight", mode: "dark", background: "#09090f", surface: "#12121c", elevated: "#1a1a28", foreground: "#f8fafc", muted: "#94a3b8" },
  pitch: { label: "Pitch black", mode: "dark", background: "#000000", surface: "#0e0e0e", elevated: "#1a1a1a", foreground: "#ffffff", muted: "#a3a3a3" },
  charcoal: { label: "Charcoal", mode: "dark", background: "#111214", surface: "#1a1c1f", elevated: "#24272b", foreground: "#f4f4f5", muted: "#a1a1aa" },
  slate: { label: "Slate", mode: "dark", background: "#0f172a", surface: "#172033", elevated: "#212c43", foreground: "#f1f5f9", muted: "#a3b1c6" },
  indigo: { label: "Indigo", mode: "dark", background: "#0d0f26", surface: "#161938", elevated: "#20244b", foreground: "#f0f1ff", muted: "#a7acd6" },
  ocean: { label: "Deep ocean", mode: "dark", background: "#061420", surface: "#0c2233", elevated: "#123048", foreground: "#eff8ff", muted: "#92b6cc" },
  teal: { label: "Teal", mode: "dark", background: "#051a1c", surface: "#0a282b", elevated: "#10363a", foreground: "#ecfdfd", muted: "#8fbcbf" },
  forest: { label: "Forest", mode: "dark", background: "#07140e", surface: "#0e2118", elevated: "#163024", foreground: "#effaf4", muted: "#94b8a6" },
  plum: { label: "Plum", mode: "dark", background: "#140a1f", surface: "#1f1230", elevated: "#2b1a42", foreground: "#fbf5ff", muted: "#b6a5c9" },
  neon: { label: "Neon night", mode: "dark", background: "#0c0118", surface: "#170a2b", elevated: "#23123f", foreground: "#fdf4ff", muted: "#c4a6dc" },
  wine: { label: "Wine", mode: "dark", background: "#1a0810", surface: "#28101a", elevated: "#381826", foreground: "#fff1f4", muted: "#c9a3ae" },
  ember: { label: "Ember", mode: "dark", background: "#1a0c06", surface: "#27140b", elevated: "#361e12", foreground: "#fff5ee", muted: "#c9a896" },
  mocha: { label: "Mocha", mode: "dark", background: "#17110d", surface: "#221a14", elevated: "#2f251d", foreground: "#f8f1ea", muted: "#b9a998" },
  daylight: { label: "Daylight", mode: "light", background: "#f7f7fb", surface: "#ffffff", elevated: "#eceef5", foreground: "#14141f", muted: "#525a6b" },
  snow: { label: "Snow", mode: "light", background: "#ffffff", surface: "#f6f7f9", elevated: "#eceef1", foreground: "#111318", muted: "#555b66" },
  sand: { label: "Warm sand", mode: "light", background: "#faf5ec", surface: "#fffdf8", elevated: "#f0e8da", foreground: "#231c12", muted: "#655a48" },
  sky: { label: "Sky", mode: "light", background: "#eef6fc", surface: "#ffffff", elevated: "#dfeaf4", foreground: "#0f2233", muted: "#46596a" },
  mint: { label: "Mint", mode: "light", background: "#eefaf4", surface: "#ffffff", elevated: "#dcefe5", foreground: "#0f2a1f", muted: "#465e53" },
  blush: { label: "Blush", mode: "light", background: "#fdf2f4", surface: "#ffffff", elevated: "#f6e2e6", foreground: "#2d1218", muted: "#6b4c53" },
  lavender: { label: "Lavender", mode: "light", background: "#f5f1fd", surface: "#ffffff", elevated: "#e8e1f6", foreground: "#1f1533", muted: "#5b5070" },
} as const;

export type ThemeKey = keyof typeof THEMES;

export const CORNERS = { sharp: { label: "Sharp", radius: "0.375rem" }, soft: { label: "Soft", radius: "0.875rem" }, round: { label: "Round", radius: "1.5rem" } } as const;

export type CornerKey = keyof typeof CORNERS;

export interface ThemeColors {
  background: string;
  surface: string;
  elevated: string;
  foreground: string;
  muted: string;
}

export interface SiteLook {
  theme?: ThemeKey | "custom";
  customTheme?: ThemeColors;
  corners?: CornerKey;
  design?: { headingFont: FontFamilyKey | ""; bodyFont: FontFamilyKey | ""; width: "narrow" | "standard" | "wide"; density: "compact" | "normal" | "airy" };
}

export function resolveTheme(look: SiteLook): ThemeColors {
  if (look.theme === "custom" && look.customTheme) return look.customTheme;
  return THEMES[look.theme === "custom" || !look.theme ? "midnight" : look.theme];
}

const SITE_WIDTHS = { narrow: "60rem", standard: "78rem", wide: "88rem" };
const SITE_GAPS = { compact: "1.25rem", normal: "2rem", airy: "3.25rem" };

const DARK_INK = "#09090f";
const LIGHT_INK = "#f8fafc";
const BACKGROUND = "#09090f";

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

export function contrastRatio(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return (lighter! + 0.05) / (darker! + 0.05);
}

/** The ink that stays legible on a button of this color, whichever color a station picks. */
export function readableInk(background: string): string {
  return contrastRatio(background, DARK_INK) >= contrastRatio(background, LIGHT_INK) ? DARK_INK : LIGHT_INK;
}

/** Below 3:1 a color fails WCAG for large text and interface parts on the dark background. */
export function isLegibleOnBackground(color: string, background: string = BACKGROUND): boolean {
  return contrastRatio(color, background) >= 3;
}

/** CSS variables for a station. Values are schema-validated hex colors and allowlisted fonts. */
export function brandingStyle(branding: Station["branding"], look: SiteLook = {}): CSSProperties {
  const fonts = FONT_PRESETS[(branding.fontFamily ?? "") as FontPreset] ?? FONT_PRESETS.auvyra;
  const theme = resolveTheme(look);
  const { design } = look;
  return {
    "--primary": branding.primaryColor,
    "--primary-foreground": readableInk(branding.primaryColor),
    "--secondary": isLegibleOnBackground(branding.accentColor, theme.background) ? branding.accentColor : theme.foreground,
    "--ring": branding.accentColor,
    "--brand-display": design?.headingFont ? FONT_FAMILIES[design.headingFont].stack : fonts.display,
    "--brand-sans": design?.bodyFont ? FONT_FAMILIES[design.bodyFont].stack : fonts.body,
    "--site-width": SITE_WIDTHS[design?.width ?? "standard"],
    "--site-gap": SITE_GAPS[design?.density ?? "normal"],
    "--background": theme.background,
    "--surface": theme.surface,
    "--surface-elevated": theme.elevated,
    "--foreground": theme.foreground,
    // A quarter of the way to the main text colour: theme greys were too faint on dark backgrounds.
    "--muted-foreground": `color-mix(in srgb, ${theme.muted} 75%, ${theme.foreground})`,
    "--radius": CORNERS[look.corners ?? "soft"].radius,
  } as CSSProperties;
}

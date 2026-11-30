"use client";

import { Button, cn, Input, Select, Textarea } from "@auvyra/ui";
import { ArrowDown, ArrowUp, CornerDownRight, Plus, Trash2, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Field } from "@/components/dashboard/ui";
import { contrastRatio, CORNERS, FONT_FAMILIES, FONT_PRESETS, isLegibleOnBackground, resolveTheme, THEMES, type CornerKey, type FontFamilyKey, type FontPreset, type ThemeKey } from "@/lib/branding";
import { LANGUAGES, type Language } from "@/lib/i18n/languages";
import { FEATURES, type BuilderValues, type CustomTheme, type DesignSettings, type FeatureKey, type NavigationItem, type SiteConfig } from "@/lib/site-config";
import { ImageField } from "./media-picker";

export type { BuilderValues };

export interface PanelProps {
  values: BuilderValues;
  set: <Key extends keyof BuilderValues>(key: Key, value: BuilderValues[Key]) => void;
  errors: Record<string, string>;
}

/** Below this, body text fails WCAG AA. */
const READABLE_TEXT = 4.5;

const isHex = (value: string) => /^#[0-9a-fA-F]{6}$/.test(value);

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-primary" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

export function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="grid gap-3 border-b border-border pb-4 last:border-0">
      <div>
        <h3 className="text-sm font-medium">{title}</h3>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field label={label}>
      <span className="flex gap-2">
        <Input type="color" aria-label={`${label} picker`} className="w-12 shrink-0 p-1" value={value} onChange={(event) => onChange(event.target.value)} />
        <Input aria-label={`${label} value`} maxLength={7} value={value} onChange={(event) => onChange(event.target.value)} />
      </span>
    </Field>
  );
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-sm text-warning">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      {children}
    </p>
  );
}

function Choice<Value extends string>({ label, value, options, onChange }: { label: string; value: Value; options: Record<Value, string>; onChange: (value: Value) => void }) {
  return (
    <Field label={label}>
      <Select value={value} onChange={(event) => onChange(event.target.value as Value)}>
        {(Object.keys(options) as Value[]).map((key) => (
          <option key={key} value={key}>
            {options[key]}
          </option>
        ))}
      </Select>
    </Field>
  );
}

const CUSTOM_COLORS: { key: keyof CustomTheme; label: string }[] = [
  { key: "background", label: "Page background" },
  { key: "surface", label: "Panels" },
  { key: "elevated", label: "Raised panels" },
  { key: "foreground", label: "Text" },
  { key: "muted", label: "Quiet text" },
];

function CustomThemeFields({ values, set }: PanelProps) {
  const theme = values.customTheme;
  const valid = CUSTOM_COLORS.every(({ key }) => isHex(theme[key]));
  return (
    <>
      {CUSTOM_COLORS.map(({ key, label }) => (
        <ColorField key={key} label={label} value={theme[key]} onChange={(value) => set("customTheme", { ...theme, [key]: value })} />
      ))}
      {valid && contrastRatio(theme.foreground, theme.background) < READABLE_TEXT && <Warning>Your text is hard to read on this background.</Warning>}
      {valid && contrastRatio(theme.muted, theme.surface) < READABLE_TEXT && <Warning>Your quiet text is hard to read on panels.</Warning>}
    </>
  );
}

export function ThemePanel({ values, set, errors }: PanelProps) {
  const background = isHex(resolveTheme(values).background) ? resolveTheme(values).background : undefined;
  const swatchClass = (key: ThemeKey | "custom") => cn("flex min-w-0 items-center gap-2 rounded-md border p-2 text-left text-sm", values.theme === key ? "border-primary" : "border-border hover:border-border-strong");
  return (
    <>
      <Group title="Theme" hint="The colors behind everything on your site.">
        <div role="radiogroup" aria-label="Theme" className="grid gap-3">
          {(["dark", "light"] as const).map((mode) => (
            <div key={mode} className="grid gap-1.5">
              <p className="text-xs font-medium tracking-wide text-muted uppercase">{mode === "dark" ? "Dark" : "Light"}</p>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(THEMES) as ThemeKey[])
                  .filter((key) => THEMES[key].mode === mode)
                  .map((key) => (
                    <button key={key} type="button" role="radio" aria-checked={values.theme === key} onClick={() => set("theme", key)} className={swatchClass(key)}>
                      <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-sm border border-border-strong" style={{ background: THEMES[key].background }}>
                        <span className="size-3 rounded-sm" style={{ background: THEMES[key].surface }}>
                          <span className="block size-3 scale-50 rounded-full" style={{ background: values.primaryColor }} />
                        </span>
                      </span>
                      <span className="truncate">{THEMES[key].label}</span>
                    </button>
                  ))}
              </div>
            </div>
          ))}
          <button type="button" role="radio" aria-checked={values.theme === "custom"} onClick={() => set("theme", "custom")} className={swatchClass("custom")}>
            <span aria-hidden="true" className="size-6 shrink-0 rounded-sm border border-border-strong bg-linear-to-br from-primary to-secondary" />
            <span className="truncate">Your own colors</span>
          </button>
        </div>
        {values.theme === "custom" && <CustomThemeFields values={values} set={set} errors={errors} />}
        <Field label="Corners">
          <Select value={values.corners} onChange={(event) => set("corners", event.target.value as CornerKey)}>
            {(Object.keys(CORNERS) as CornerKey[]).map((key) => (
              <option key={key} value={key}>
                {CORNERS[key].label}
              </option>
            ))}
          </Select>
        </Field>
      </Group>
      <Group title="Colors and typography">
        <ColorField label="Primary color" value={values.primaryColor} onChange={(value) => set("primaryColor", value)} />
        <ColorField label="Accent color" value={values.accentColor} onChange={(value) => set("accentColor", value)} />
        {(errors.primaryColor || errors.accentColor) && <p className="text-sm text-danger">Use six-digit colors such as #8B5CF6.</p>}
        {isHex(values.accentColor) && background && !isLegibleOnBackground(values.accentColor, background) && <Warning>This accent is hard to read on this theme. Links will use your text color instead.</Warning>}
        <Field label="Typography">
          <Select value={values.font} onChange={(event) => set("font", event.target.value as FontPreset)}>
            {Object.entries(FONT_PRESETS).map(([key, preset]) => (
              <option key={key} value={key}>
                {preset.label}
              </option>
            ))}
          </Select>
        </Field>
      </Group>
      <Group title="Identity">
        <Field label="Tagline" hint="Shown in the welcome card on your homepage." error={errors.tagline}>
          <Input maxLength={160} value={values.tagline} onChange={(event) => set("tagline", event.target.value)} />
        </Field>
        <ImageField absolute label="Logo" hint="Until you add one, your site uses the Auvyra mark in your colors." error={errors.logoUrl} value={values.logoUrl} onChange={(url) => set("logoUrl", url)} />
        <ImageField absolute label="Favicon" error={errors.faviconUrl} value={values.faviconUrl} onChange={(url) => set("faviconUrl", url)} />
      </Group>
    </>
  );
}

const FONT_CHOICES = { "": "Follow the typography setting", ...Object.fromEntries(Object.entries(FONT_FAMILIES).map(([key, family]) => [key, family.label])) } as Record<FontFamilyKey | "", string>;

export function DesignPanel({ values, set, errors }: PanelProps) {
  const { design } = values;
  const patch = (fields: Partial<DesignSettings>) => set("design", { ...design, ...fields });
  return (
    <>
      <Group title="Layout" hint="How wide your site runs and how much room it leaves.">
        <Choice label="Site width" value={design.width} options={{ narrow: "Narrow", standard: "Standard", wide: "Wide" }} onChange={(width) => patch({ width })} />
        <Choice label="Spacing between sections" value={design.density} options={{ compact: "Compact", normal: "Normal", airy: "Airy" }} onChange={(density) => patch({ density })} />
      </Group>
      <Group title="Buttons and cards">
        <Choice label="Buttons" value={design.buttons} options={{ rounded: "Rounded", pill: "Pill", square: "Square" }} onChange={(buttons) => patch({ buttons })} />
        <Choice label="Cards" value={design.cards} options={{ outlined: "Outlined", elevated: "Shadowed", flat: "Flat", glass: "Glass" }} onChange={(cards) => patch({ cards })} />
      </Group>
      <Group title="Headings">
        <Choice label="Section headings" value={design.headings} options={{ rule: "With a dashed line", plain: "Plain", underline: "Underlined", filled: "Filled band" }} onChange={(headings) => patch({ headings })} />
        <Choice label="Heading capitals" value={design.headingCase} options={{ upper: "ALL CAPITALS", normal: "Normal" }} onChange={(headingCase) => patch({ headingCase })} />
        <Choice label="Heading font" value={design.headingFont} options={FONT_CHOICES} onChange={(headingFont) => patch({ headingFont })} />
        <Choice label="Body font" value={design.bodyFont} options={FONT_CHOICES} onChange={(bodyFont) => patch({ bodyFont })} />
      </Group>
      <Group title="Player" hint="The bar along the bottom and the moving audio bars.">
        <Choice label="Player bar" value={design.playerBar} options={{ full: "Full width", compact: "Small, in the corner" }} onChange={(playerBar) => patch({ playerBar })} />
        <Choice label="Audio bar style" value={design.barStyle} options={{ bars: "Bars", mirror: "Mirrored", thin: "Thin lines" }} onChange={(barStyle) => patch({ barStyle })} />
        <Choice label="Audio bar color" value={design.barColor} options={{ primary: "Primary color", accent: "Accent color", gradient: "Primary to accent" }} onChange={(barColor) => patch({ barColor })} />
      </Group>
      <Group title="Site background" hint="Behind everything, on every page.">
        <Choice label="Pattern" value={design.pattern} options={{ none: "None", dots: "Dots", grid: "Grid", diagonal: "Diagonal lines" }} onChange={(pattern) => patch({ pattern })} />
        <ImageField label="Background image" error={errors["design.backgroundImage"]} value={design.backgroundImage} onChange={(backgroundImage) => patch({ backgroundImage })} />
        {design.backgroundImage && (
          <>
            <Field label={`Fade the image: ${design.backgroundDim}%`}>
              <input type="range" min={0} max={95} step={5} value={design.backgroundDim} className="w-full accent-primary" onChange={(event) => patch({ backgroundDim: Number(event.target.value) })} />
            </Field>
            <Toggle label="Keep the image still while scrolling" checked={design.backgroundFixed} onChange={(backgroundFixed) => patch({ backgroundFixed })} />
          </>
        )}
      </Group>
      <Group title="Effects">
        <Toggle label="Animate sections as they scroll in" checked={design.motion} onChange={(motion) => patch({ motion })} />
        <Toggle label="Scrolling now playing line under the header" checked={design.ticker} onChange={(ticker) => patch({ ticker })} />
      </Group>
    </>
  );
}

const LINK_LIMIT = 12;

/** The address list every link field suggests from. */
function PageSuggestions({ pages }: { pages: { label: string; path: string }[] }) {
  return (
    <datalist id="site-pages">
      {pages.map((page) => (
        <option key={page.path} value={page.path}>
          {page.label}
        </option>
      ))}
    </datalist>
  );
}

function LinkRow({ link, name, errorKey, errors, onChange }: { link: { label: string; href: string }; name: string; errorKey: string; errors: Record<string, string>; onChange: (patch: { label?: string; href?: string }) => void }) {
  const error = errors[`${errorKey}.label`] ?? errors[`${errorKey}.href`];
  return (
    <>
      <Input aria-label={`${name} label`} maxLength={40} value={link.label} onChange={(event) => onChange({ label: event.target.value })} />
      <Input aria-label={`${name} address`} list="site-pages" placeholder="/about" value={link.href} onChange={(event) => onChange({ href: event.target.value })} />
      {error && <p className="text-sm text-danger">{error}</p>}
    </>
  );
}

export function MenuPanel({ values, set, errors, pages }: PanelProps & { pages: { label: string; path: string }[] }) {
  const menu = values.navigation;
  const update = (index: number, patch: Partial<NavigationItem>) => set("navigation", menu.map((link, position) => (position === index ? { ...link, ...patch } : link)));
  function move(index: number, offset: -1 | 1) {
    const next = [...menu];
    const [link] = next.splice(index, 1);
    next.splice(index + offset, 0, link!);
    set("navigation", next);
  }

  return (
    <Group title="Menu" hint="Your header menu. Add links under one to make a dropdown.">
      <PageSuggestions pages={pages} />
      <ul className="grid gap-2">
        {menu.map((link, index) => (
          <li key={index} className="grid gap-1.5 rounded-md border border-border p-2">
            <LinkRow link={link} name={`Link ${index + 1}`} errorKey={`navigation.${index}`} errors={errors} onChange={(patch) => update(index, patch)} />
            <div className="flex items-center gap-0.5">
              <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`Move link ${index + 1} up`} disabled={index === 0} onClick={() => move(index, -1)}>
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`Move link ${index + 1} down`} disabled={index === menu.length - 1} onClick={() => move(index, 1)}>
                <ArrowDown aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`Add a dropdown link under link ${index + 1}`} disabled={link.children.length >= LINK_LIMIT} onClick={() => update(index, { children: [...link.children, { label: "New link", href: "/" }] })}>
                <CornerDownRight aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" size="icon" className="ml-auto size-7" aria-label={`Remove link ${index + 1}`} onClick={() => set("navigation", menu.filter((_, position) => position !== index))}>
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
            {link.children.map((child, childIndex) => (
              <div key={childIndex} className="ml-3 grid gap-1.5 border-l-2 border-border pl-2">
                <LinkRow
                  link={child}
                  name={`Link ${index + 1} dropdown ${childIndex + 1}`}
                  errorKey={`navigation.${index}.children.${childIndex}`}
                  errors={errors}
                  onChange={(patch) => update(index, { children: link.children.map((other, position) => (position === childIndex ? { ...other, ...patch } : other)) })}
                />
                <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => update(index, { children: link.children.filter((_, position) => position !== childIndex) })}>
                  <Trash2 aria-hidden="true" /> Remove
                </Button>
              </div>
            ))}
          </li>
        ))}
      </ul>
      <Button type="button" variant="secondary" size="sm" className="w-fit" disabled={menu.length >= LINK_LIMIT} onClick={() => set("navigation", [...menu, { label: "New link", href: "/", children: [] }])}>
        <Plus aria-hidden="true" /> Add link
      </Button>
      <p className="text-xs text-muted">Features with something to show, such as Requests and Events, join the menu by themselves unless you add them here.</p>
    </Group>
  );
}

export function HeaderPanel({ values, set, errors }: PanelProps) {
  const { design } = values;
  return (
    <>
      <Group title="Announcement bar" hint="A message across the top of every page.">
        <Toggle label="Show the announcement" checked={values.announcement.enabled} onChange={(enabled) => set("announcement", { ...values.announcement, enabled })} />
        <Field label="Announcement text" error={errors["announcement.text"]}>
          <Input maxLength={200} value={values.announcement.text} onChange={(event) => set("announcement", { ...values.announcement, text: event.target.value })} />
        </Field>
        <Field label="Announcement link" hint="Optional." error={errors["announcement.href"]}>
          <Input value={values.announcement.href} onChange={(event) => set("announcement", { ...values.announcement, href: event.target.value })} />
        </Field>
      </Group>
      <Group title="Header">
        <Field label="Header layout">
          <Select value={values.headerStyle} onChange={(event) => set("headerStyle", event.target.value as BuilderValues["headerStyle"])}>
            <option value="standard">Logo left, menu beside it</option>
            <option value="centered">Logo centered, menu below</option>
          </Select>
        </Field>
        <Choice label="Logo size" value={design.logoSize} options={{ small: "Small", medium: "Medium", large: "Large" }} onChange={(logoSize) => set("design", { ...design, logoSize })} />
        <Toggle label="Keep the header on screen while scrolling" checked={values.stickyHeader} onChange={(value) => set("stickyHeader", value)} />
        <Toggle label="Show the Listen live button in the header" checked={values.showListenButton} onChange={(value) => set("showListenButton", value)} />
        <Toggle label="Show the Request button in the header" checked={values.showRequestButton} onChange={(value) => set("showRequestButton", value)} />
        <Toggle label="Show a search button in the header" checked={design.headerSearch} onChange={(headerSearch) => set("design", { ...design, headerSearch })} />
        <Toggle label="Show social icons in the header" checked={design.headerSocials} onChange={(headerSocials) => set("design", { ...design, headerSocials })} />
      </Group>
      <FooterFields values={values} set={set} errors={errors} />
    </>
  );
}

function FooterFields({ values, set, errors }: PanelProps) {
  return (
    <Group title="Footer">
      <Field label="Footer text" error={errors.footerText}>
        <Textarea maxLength={280} value={values.footerText} onChange={(event) => set("footerText", event.target.value)} />
      </Field>
      <Field label="Copyright line" hint="Leave empty to use the year and your station name.">
        <Input maxLength={120} value={values.footerCopyright} onChange={(event) => set("footerCopyright", event.target.value)} />
      </Field>
      <Toggle label="Show your menu in the footer" checked={values.footerShowMenu} onChange={(value) => set("footerShowMenu", value)} />
      <Toggle label="Show Powered by Auvyra in the footer" checked={values.showPoweredBy} onChange={(value) => set("showPoweredBy", value)} />
      <p className="text-xs text-muted">Extra footer links, such as Privacy Policy.</p>
      {values.footerLinks.map((link, index) => {
        const setLink = (patch: Partial<typeof link>) => set("footerLinks", values.footerLinks.map((other, position) => (position === index ? { ...other, ...patch } : other)));
        return (
          <div key={index} className="flex gap-1">
            <Input aria-label={`Footer link ${index + 1} label`} placeholder="Label" value={link.label} onChange={(event) => setLink({ label: event.target.value })} />
            <Input aria-label={`Footer link ${index + 1} address`} placeholder="/privacy" value={link.href} onChange={(event) => setLink({ href: event.target.value })} />
            <Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label={`Remove footer link ${index + 1}`} onClick={() => set("footerLinks", values.footerLinks.filter((_, position) => position !== index))}>
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        );
      })}
      <Button type="button" variant="secondary" size="sm" className="w-fit" disabled={values.footerLinks.length >= 8} onClick={() => set("footerLinks", [...values.footerLinks, { label: "Link", href: "/" }])}>
        <Plus aria-hidden="true" /> Add footer link
      </Button>
    </Group>
  );
}

export function TopBandPanel({ values, set }: PanelProps) {
  return (
    <Group title="Top band" hint="The live player across the top of your homepage.">
      <Toggle label="Show the audio bars" checked={values.deck.bars} onChange={(bars) => set("deck", { ...values.deck, bars })} />
      <Toggle label="Show track artwork" checked={values.deck.artwork} onChange={(artwork) => set("deck", { ...values.deck, artwork })} />
      <Toggle label="Show who is on air" checked={values.deck.host} onChange={(host) => set("deck", { ...values.deck, host })} />
      <Toggle label="Show the listener count publicly" checked={values.showListenerCount} onChange={(value) => set("showListenerCount", value)} />
    </Group>
  );
}

export function FeaturesPanel({ values, set, embedCode }: PanelProps & { embedCode: string }) {
  return (
    <>
      <Group title="Language" hint="The language visitors see your website in. Your own words, such as news and show names, stay as you wrote them.">
        <Field label="Website language">
          <Select value={values.language} onChange={(event) => set("language", event.target.value as Language)}>
            {(Object.keys(LANGUAGES) as Language[]).map((code) => (
              <option key={code} value={code}>
                {LANGUAGES[code]}
              </option>
            ))}
          </Select>
        </Field>
      </Group>
      <Group title="Listener features" hint="Turn off anything your station does not want.">
        {(Object.keys(FEATURES) as FeatureKey[]).map((key) => (
          <Toggle key={key} label={FEATURES[key]} checked={values.features[key]} onChange={(on) => set("features", { ...values.features, [key]: on })} />
        ))}
      </Group>
      {values.features.embed && (
        <Group title="Embed your player" hint="Paste this into any other website.">
          <Textarea readOnly aria-label="Embed code" rows={4} className="font-mono text-xs" value={embedCode} />
        </Group>
      )}
    </>
  );
}

type Popup = SiteConfig["popup"];
type Contact = SiteConfig["contactInfo"];

export function ExtrasPanel({ values, set, errors }: PanelProps) {
  const { popup, cookieNotice, contactInfo } = values;
  const patchPopup = (fields: Partial<Popup>) => set("popup", { ...popup, ...fields });
  const patchContact = (fields: Partial<Contact>) => set("contactInfo", { ...contactInfo, ...fields });
  return (
    <>
      <Group title="Contact details" hint="Shown in your footer and on the Contact page, once filled in.">
        <Field label="Email" error={errors["contactInfo.email"]}>
          <Input type="email" value={contactInfo.email} onChange={(event) => patchContact({ email: event.target.value })} />
        </Field>
        <Field label="Phone">
          <Input maxLength={40} value={contactInfo.phone} onChange={(event) => patchContact({ phone: event.target.value })} />
        </Field>
        <Field label="WhatsApp number" hint="With the country code, such as +44 7700 900000.">
          <Input maxLength={40} value={contactInfo.whatsapp} onChange={(event) => patchContact({ whatsapp: event.target.value })} />
        </Field>
        <Field label="Address">
          <Textarea rows={2} maxLength={300} value={contactInfo.address} onChange={(event) => patchContact({ address: event.target.value })} />
        </Field>
        <Field label="Studio hours">
          <Input maxLength={200} value={contactInfo.hours} onChange={(event) => patchContact({ hours: event.target.value })} />
        </Field>
      </Group>
      <Group title="Welcome popup" hint="Appears once per visit, for an offer or a big announcement.">
        <Toggle label="Show the popup" checked={popup.enabled} onChange={(enabled) => patchPopup({ enabled })} />
        <Field label="Popup heading">
          <Input maxLength={120} value={popup.heading} onChange={(event) => patchPopup({ heading: event.target.value })} />
        </Field>
        <Field label="Popup text">
          <Textarea rows={3} maxLength={500} value={popup.body} onChange={(event) => patchPopup({ body: event.target.value })} />
        </Field>
        <Field label="Button label">
          <Input maxLength={40} value={popup.label} onChange={(event) => patchPopup({ label: event.target.value })} />
        </Field>
        <Field label="Button link" error={errors["popup.href"]}>
          <Input value={popup.href} onChange={(event) => patchPopup({ href: event.target.value })} />
        </Field>
        <Field label="Seconds before it appears">
          <Input type="number" min={0} max={120} value={popup.delaySeconds} onChange={(event) => patchPopup({ delaySeconds: Math.min(120, Math.max(0, Number(event.target.value) || 0)) })} />
        </Field>
      </Group>
      <Group title="Cookie notice" hint="A short message until a visitor dismisses it.">
        <Toggle label="Show a cookie notice" checked={cookieNotice.enabled} onChange={(enabled) => set("cookieNotice", { ...cookieNotice, enabled })} />
        <Field label="Notice text">
          <Textarea rows={2} maxLength={300} value={cookieNotice.text} onChange={(event) => set("cookieNotice", { ...cookieNotice, text: event.target.value })} />
        </Field>
        <Field label="Learn more link" hint="Optional, such as your privacy page." error={errors["cookieNotice.href"]}>
          <Input value={cookieNotice.href} onChange={(event) => set("cookieNotice", { ...cookieNotice, href: event.target.value })} />
        </Field>
      </Group>
    </>
  );
}

export function AdvancedPanel({ values, set, errors }: PanelProps) {
  return (
    <Group title="Custom CSS" hint="Applies to your public website only. Styling mistakes can make parts of it unreadable.">
      <Field label="CSS" error={errors.customCss}>
        <Textarea rows={16} spellCheck={false} className="font-mono text-xs" value={values.customCss} onChange={(event) => set("customCss", event.target.value)} />
      </Field>
    </Group>
  );
}

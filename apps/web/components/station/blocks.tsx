import { Badge, Button, Card, cn } from "@auvyra/ui";
import { Check, ChevronDown, ImagePlus, Quote } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { resolveTheme } from "@/lib/branding";
import { getPublicSite } from "@/lib/public-site";
import { sanitizeRichText } from "@/lib/sanitize";
import { blockName, isWithinDates, youtubeId, type Block, type BlockStyle } from "@/lib/site-config";
import { Countdown } from "./community";
import { Widget } from "./widgets";
import type { Translate } from "@/lib/i18n/languages";
import { getI18n } from "@/lib/i18n/server";

function SiteAnchor({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return href.startsWith("/") ? (
    <Link href={href} className={className}>
      {children}
    </Link>
  ) : (
    <a href={href} rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}

function BlockHeading({ children }: { children: ReactNode }) {
  return (
    <h2 data-field="heading" className="rail-title mb-3 font-display text-sm font-semibold tracking-[0.12em] uppercase opacity-90">
      {children}
    </h2>
  );
}

/** Empty fields stay editable in the builder, and visitors never see them. */
function Placeholder({ children }: { children: ReactNode }) {
  return <div className="grid min-h-24 place-items-center rounded-lg border border-dashed border-border-strong p-4 text-center text-sm text-muted">{children}</div>;
}

function ImageSlot({ url, alt, editing, className }: { url: string; alt: string; editing: boolean; className: string }) {
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt={alt} loading="lazy" className={cn("object-cover", className)} />;
  }
  if (!editing) return null;
  return (
    <div className={cn("grid place-items-center rounded-lg border border-dashed border-border-strong text-muted", className)}>
      <ImagePlus className="size-6" aria-hidden="true" />
    </div>
  );
}

function BlockButton({ label, href, inverted = false }: { label: string; href: string; inverted?: boolean }) {
  if (!label) return null;
  const content = <span data-field="label">{label}</span>;
  return (
    <Button asChild variant={inverted ? "secondary" : "default"} className="mt-4">
      {href ? <SiteAnchor href={href}>{content}</SiteAnchor> : <span>{content}</span>}
    </Button>
  );
}

function ListHeading({ heading, editing }: { heading: string; editing: boolean }) {
  return heading || editing ? <BlockHeading>{heading}</BlockHeading> : null;
}

/** Text in embedded code would otherwise be black, which vanishes on a dark theme. */
async function EmbedFrame({ html, title, height, editing }: { html: string; title: string; height: number; editing: boolean }) {
  const { config } = await getPublicSite();
  return (
    <iframe
      srcDoc={`<!doctype html><style>body{margin:0;color:${resolveTheme(config).foreground};font-family:system-ui,sans-serif}</style>${html}`}
      title={title}
      sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms"
      loading="lazy"
      style={{ height }}
      className={cn("w-full rounded-lg border-0", editing && "pointer-events-none")}
    />
  );
}

const BlockContent = ({ block, editing, inverted, t }: { block: Block; editing: boolean; inverted: boolean; t: Translate }): ReactNode => {
  switch (block.type) {
    case "hero":
      return (
        <div className="relative isolate overflow-hidden rounded-lg px-6 py-16 text-center sm:py-24">
          {block.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={block.imageUrl} alt="" className="absolute inset-0 -z-10 size-full object-cover opacity-40" />
          )}
          <h2 data-field="heading" className="font-display text-4xl font-semibold tracking-tight sm:text-6xl">
            {block.heading}
          </h2>
          {(block.body || editing) && (
            <p data-field="body" className={cn("mx-auto mt-3 max-w-xl text-lg", !inverted && "opacity-80")}>
              {block.body}
            </p>
          )}
          <BlockButton label={block.label} href={block.href} inverted={inverted} />
        </div>
      );
    case "split":
      return (
        <div className="grid items-center gap-6 md:grid-cols-2">
          <ImageSlot url={block.imageUrl} alt="" editing={editing} className={cn("aspect-[4/3] w-full rounded-lg", block.flip && "md:order-2")} />
          <div>
            <h2 data-field="heading" className="font-display text-3xl font-semibold tracking-tight">
              {block.heading}
            </h2>
            <p data-field="body" className={cn("mt-2 whitespace-pre-line", !inverted && "opacity-80")}>
              {block.body}
            </p>
            <BlockButton label={block.label} href={block.href} inverted={inverted} />
          </div>
        </div>
      );
    case "text":
      return (
        <section>
          <ListHeading heading={block.heading} editing={editing} />
          <p data-field="body" className={cn("whitespace-pre-line", !inverted && "opacity-80")}>
            {block.body}
          </p>
        </section>
      );
    case "richtext":
      if (!block.html) return editing ? <Placeholder>Write your text in the settings panel.</Placeholder> : null;
      return <div className="prose-docs" dangerouslySetInnerHTML={{ __html: sanitizeRichText(block.html) }} />;
    case "image": {
      const image = <ImageSlot url={block.url} alt={block.alt} editing={editing} className="min-h-32 w-full rounded-lg" />;
      return block.href && block.url ? <SiteAnchor href={block.href}>{image}</SiteAnchor> : image;
    }
    case "banner":
      return (
        <Card className="p-5 text-center text-foreground sm:p-8">
          <h2 data-field="heading" className="font-display text-2xl font-semibold tracking-tight">
            {block.heading}
          </h2>
          {(block.body || editing) && (
            <p data-field="body" className="mx-auto mt-2 max-w-xl text-muted">
              {block.body}
            </p>
          )}
          <BlockButton label={block.label} href={block.href} />
        </Card>
      );
    case "video": {
      const id = youtubeId(block.url);
      if (!id) return editing ? <Placeholder>Add a YouTube link in the settings panel.</Placeholder> : null;
      return (
        <section>
          {block.heading && <BlockHeading>{block.heading}</BlockHeading>}
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${id}`}
            title={block.heading || t("Video")}
            loading="lazy"
            allow="encrypted-media; picture-in-picture"
            allowFullScreen
            className={cn("aspect-video w-full rounded-lg border border-border", editing && "pointer-events-none")}
          />
        </section>
      );
    }
    case "cards":
      return (
        <section>
          <ListHeading heading={block.heading} editing={editing} />
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-3">
            {block.items.map((item, index) => {
              const card = (
                <>
                  <ImageSlot url={item.imageUrl} alt="" editing={false} className="aspect-video w-full" />
                  <div className="p-4 text-left">
                    <h3 className="font-semibold tracking-tight text-foreground">{item.title}</h3>
                    {item.body && <p className="mt-1 text-sm text-muted">{item.body}</p>}
                  </div>
                </>
              );
              return (
                <li key={index} className="site-card overflow-hidden rounded-lg border border-border bg-surface">
                  {item.href ? <SiteAnchor href={item.href}>{card}</SiteAnchor> : card}
                </li>
              );
            })}
          </ul>
          {block.items.length === 0 && editing && <Placeholder>Add cards in the settings panel.</Placeholder>}
        </section>
      );
    case "gallery": {
      const images = block.images.filter((image) => image.url);
      return (
        <section>
          <ListHeading heading={block.heading} editing={editing} />
          <ul className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {images.map((image, index) => (
              <li key={index}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image.url} alt={image.alt} loading="lazy" className="aspect-square w-full rounded-lg object-cover" />
              </li>
            ))}
          </ul>
          {images.length === 0 && editing && <Placeholder>Add images in the settings panel.</Placeholder>}
        </section>
      );
    }
    case "sponsors": {
      const items = block.items.filter((item) => item.imageUrl);
      return (
        <section>
          <ListHeading heading={block.heading} editing={editing} />
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-3">
            {items.map((item, index) => {
              // eslint-disable-next-line @next/next/no-img-element
              const logo = <img src={item.imageUrl} alt={item.name} loading="lazy" className="mx-auto h-14 max-w-full object-contain" />;
              return (
                <li key={index} className="site-card grid place-items-center rounded-lg border border-border bg-surface p-3">
                  {item.href ? <SiteAnchor href={item.href}>{logo}</SiteAnchor> : logo}
                </li>
              );
            })}
          </ul>
          {items.length === 0 && editing && <Placeholder>Add sponsors in the settings panel.</Placeholder>}
        </section>
      );
    }
    case "quote":
      return (
        <figure className="text-center">
          <Quote className="mx-auto mb-2 size-6 opacity-70" aria-hidden="true" />
          <blockquote data-field="text" className="mx-auto max-w-2xl font-display text-2xl tracking-tight">
            {block.text}
          </blockquote>
          {(block.author || editing) && (
            <figcaption data-field="author" className="mt-2 text-sm opacity-80">
              {block.author}
            </figcaption>
          )}
        </figure>
      );
    case "faq":
      return (
        <section>
          <ListHeading heading={block.heading} editing={editing} />
          <div className="grid gap-2">
            {block.items.map((item, index) => (
              <details key={index} className="site-card group rounded-lg border border-border bg-surface p-3 text-foreground">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-medium">
                  {item.question}
                  <ChevronDown className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <p className="mt-2 whitespace-pre-line text-sm text-muted">{item.answer}</p>
              </details>
            ))}
          </div>
          {block.items.length === 0 && editing && <Placeholder>Add questions in the settings panel.</Placeholder>}
        </section>
      );
    case "stats":
      return (
        <section>
          <ListHeading heading={block.heading} editing={editing} />
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-3 text-center">
            {block.items.map((item, index) => (
              <div key={index} className="site-card rounded-lg border border-border bg-surface p-4 text-foreground">
                <dd className="font-display text-3xl font-semibold tracking-tight tabular-nums">{item.value}</dd>
                <dt className="mt-1 text-sm text-muted">{item.label}</dt>
              </div>
            ))}
          </dl>
          {block.items.length === 0 && editing && <Placeholder>Add numbers in the settings panel.</Placeholder>}
        </section>
      );
    case "pricing":
      return (
        <section>
          <ListHeading heading={block.heading} editing={editing} />
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-3">
            {block.plans.map((plan, index) => (
              <li key={index} className={cn("site-card grid content-start gap-2 rounded-lg border bg-surface p-5 text-left text-foreground", plan.highlight ? "border-primary" : "border-border")}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display font-semibold tracking-tight">{plan.name}</h3>
                  {plan.highlight && <Badge variant="primary">{t("Popular")}</Badge>}
                </div>
                <p className="font-display text-3xl font-semibold tracking-tight">{plan.price}</p>
                <ul className="grid gap-1 text-sm text-muted">
                  {plan.features
                    .split("\n")
                    .filter((line) => line.trim())
                    .map((line) => (
                      <li key={line} className="flex items-start gap-1.5">
                        <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" /> {line}
                      </li>
                    ))}
                </ul>
                <BlockButton label={plan.label} href={plan.href} />
              </li>
            ))}
          </ul>
          {block.plans.length === 0 && editing && <Placeholder>Add plans in the settings panel.</Placeholder>}
        </section>
      );
    case "support": {
      const { goal } = block;
      const percent = goal.target > 0 ? Math.min(100, Math.round((goal.raised / goal.target) * 100)) : 0;
      const money = (value: number) => `${goal.currency}${value.toLocaleString("en")}`;
      const links = block.links.filter((link) => link.label && link.href);
      return (
        <section className="mx-auto grid max-w-2xl gap-3">
          {(block.heading || editing) && (
            <h2 data-field="heading" className="font-display text-3xl font-semibold tracking-tight">
              {block.heading}
            </h2>
          )}
          {(block.body || editing) && (
            <p data-field="body" className="whitespace-pre-line opacity-90">
              {block.body}
            </p>
          )}
          {goal.show && goal.target > 0 && (
            <div className="grid gap-1.5 text-left">
              <div role="progressbar" aria-label={goal.note || t("Fundraising goal")} aria-valuemin={0} aria-valuemax={goal.target} aria-valuenow={Math.min(goal.raised, goal.target)} className="h-3 overflow-hidden rounded-full bg-foreground/10">
                <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
              </div>
              <p className="flex flex-wrap justify-between gap-2 text-sm">
                <span>
                  <strong className="font-display text-lg tabular-nums">{money(goal.raised)}</strong> {t("of {target}", { target: money(goal.target) })}
                </span>
                {goal.note && <span className="opacity-80">{goal.note}</span>}
              </p>
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            {links.map((link, index) => (
              <Button key={index} asChild variant={index === 0 ? "default" : "secondary"} className="mt-1">
                <SiteAnchor href={link.href}>{link.label}</SiteAnchor>
              </Button>
            ))}
          </div>
          {links.length === 0 && editing && <Placeholder>Add your donation links, such as PayPal, Ko-fi or Patreon, in the settings panel.</Placeholder>}
        </section>
      );
    }
    case "links":
      return (
        <section>
          <ListHeading heading={block.heading} editing={editing} />
          <ul className="flex flex-wrap justify-center gap-2">
            {block.items.map((item, index) => (
              <li key={index}>
                <Button asChild variant={index === 0 ? "default" : "secondary"}>
                  {item.href ? <SiteAnchor href={item.href}>{item.label}</SiteAnchor> : <span>{item.label}</span>}
                </Button>
              </li>
            ))}
          </ul>
          {block.items.length === 0 && editing && <Placeholder>Add buttons in the settings panel.</Placeholder>}
        </section>
      );
    case "countdown":
      return (
        <section className="grid gap-3 text-center">
          {(block.heading || editing) && (
            <h2 data-field="heading" className="font-display text-2xl font-semibold tracking-tight">
              {block.heading}
            </h2>
          )}
          {block.target ? <Countdown target={block.target} doneText={block.doneText} /> : editing && <Placeholder>Choose a date in the settings panel.</Placeholder>}
        </section>
      );
    case "map":
      if (!block.query) return editing ? <Placeholder>Add an address in the settings panel.</Placeholder> : null;
      return (
        <section>
          {block.heading && <BlockHeading>{block.heading}</BlockHeading>}
          <iframe
            src={`https://www.google.com/maps?q=${encodeURIComponent(block.query)}&output=embed`}
            title={block.heading || t("Map of {place}", { place: block.query })}
            loading="lazy"
            referrerPolicy="no-referrer"
            className={cn("aspect-video w-full rounded-lg border border-border", editing && "pointer-events-none")}
          />
        </section>
      );
    case "embed":
      if (!block.html) return editing ? <Placeholder>Paste embed code in the settings panel.</Placeholder> : null;
      return (
        <section>
          {block.heading && <BlockHeading>{block.heading}</BlockHeading>}
          <EmbedFrame html={block.html} title={block.heading || t("Embedded content")} height={block.height} editing={editing} />
        </section>
      );
    case "divider":
      return block.line ? <hr className="border-border" /> : <div aria-hidden="true" className="mx-auto h-1 w-24 rounded-full bg-primary" />;
    case "spacer":
      return <div className={{ small: "h-6", medium: "h-16", large: "h-32" }[block.size]} />;
    case "widget":
      return <Widget kind={block.kind} />;
  }
};

const BACKGROUNDS: Record<BlockStyle["background"], string> = {
  none: "",
  surface: "bg-surface border-y border-border",
  primary: "bg-primary text-primary-foreground",
  accent: "bg-secondary text-background",
  custom: "",
};
const PADDING = { none: "", normal: "py-8", large: "py-16" };

function frameStyle(style: BlockStyle): CSSProperties {
  const dim = style.overlay / 100;
  return {
    ...(style.background === "custom" && style.backgroundColor ? { backgroundColor: style.backgroundColor } : {}),
    ...(style.textColor ? { color: style.textColor } : {}),
    ...(style.imageUrl ? { backgroundImage: `linear-gradient(rgba(0,0,0,${dim}),rgba(0,0,0,${dim})),url(${JSON.stringify(style.imageUrl)})`, backgroundSize: "cover", backgroundPosition: "center", color: style.textColor || "#ffffff" } : {}),
  };
}

export const hideClass = (hideOn: BlockStyle["hideOn"]) => (hideOn === "phone" ? "max-md:hidden" : hideOn === "desktop" ? "md:hidden" : "");

/** A block a station wrote itself. Everything here renders as text, never as HTML, except sanitized rich text. */
export async function BlockView({ block, editing = false, fullWidth = false }: { block: Block; editing?: boolean; fullWidth?: boolean }) {
  const { t } = await getI18n();
  const { style } = block;
  if (!editing && !isWithinDates(style.showFrom, style.showUntil)) return null;
  const inverted = style.background === "primary" || style.background === "accent" || Boolean(style.imageUrl) || style.background === "custom";
  const framed = style.background !== "none" || Boolean(style.imageUrl);
  const content = <BlockContent block={block} editing={editing} inverted={inverted} t={t} />;

  return (
    <div
      id={style.anchor || undefined}
      data-animate={style.animation === "none" ? undefined : style.animation}
      style={frameStyle(style)}
      className={cn(BACKGROUNDS[style.background], PADDING[style.padding], framed && !fullWidth && "rounded-lg px-5", style.align === "center" && "text-center", hideClass(style.hideOn), "scroll-mt-20")}
    >
      <div className={cn(fullWidth && "site-width mx-auto px-4 sm:px-8", style.width === "narrow" && "mx-auto max-w-2xl")}>{content}</div>
    </div>
  );
}

/** What a station has added to a page. The canvas can always drop into these. */
export async function PageBlocks({ blocks, place = "below" }: { blocks: Block[]; place?: "above" | "below" }) {
  const { preview } = await getPublicSite();
  const shown = blocks.map((block, index) => ({ block, index })).filter(({ block }) => block.style.placement === place);
  if (shown.length === 0 && !preview) return null;
  return (
    <div data-builder-zone={place === "above" ? "page-above" : "page"} className={cn("site-width mx-auto grid gap-[var(--site-gap)] px-4 sm:px-8", place === "above" ? "pt-8" : "pb-10")}>
      {shown.map(({ block, index }) => (
        <div key={index} data-builder-id={`page:${index}`} data-builder-label={blockName(block)}>
          <BlockView block={block} editing={preview} />
        </div>
      ))}
    </div>
  );
}

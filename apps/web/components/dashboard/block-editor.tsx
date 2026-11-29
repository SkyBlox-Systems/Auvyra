"use client";

import { Button, Input, Select, Textarea } from "@auvyra/ui";
import { Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ImageField } from "@/components/builder/media-picker";
import { fromLocalInput, toLocalInput } from "@/lib/format";
import { WIDGET_KINDS, type Block, type BlockStyle, type WidgetKind } from "@/lib/site-config";
import { RichTextEditor } from "./rich-text-editor";
import { Field } from "./ui";

function Text({ label, value, onChange, hint }: { label: string; value: string; onChange: (value: string) => void; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <Input value={value} onChange={(event) => onChange(event.target.value)} />
    </Field>
  );
}

function LongText({ label, value, onChange, hint, rows = 3 }: { label: string; value: string; onChange: (value: string) => void; hint?: string; rows?: number }) {
  return (
    <Field label={label} hint={hint}>
      <Textarea rows={rows} value={value} onChange={(event) => onChange(event.target.value)} />
    </Field>
  );
}

/** Editable rows of a repeating field, such as cards or questions. */
function Rows<Item>({ label, items, blank, onChange, render }: { label: string; items: Item[]; blank: Item; onChange: (items: Item[]) => void; render: (item: Item, update: (patch: Partial<Item>) => void) => ReactNode }) {
  return (
    <div className="grid gap-2">
      {items.map((item, index) => (
        <div key={index} className="grid gap-2 rounded-md border border-border p-2">
          {render(item, (patch) => onChange(items.map((other, position) => (position === index ? { ...other, ...patch } : other))))}
          <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => onChange(items.filter((_, position) => position !== index))}>
            <Trash2 aria-hidden="true" /> Remove
          </Button>
        </div>
      ))}
      <Button type="button" variant="secondary" size="sm" className="w-fit" onClick={() => onChange([...items, blank])}>
        <Plus aria-hidden="true" /> Add {label}
      </Button>
    </div>
  );
}

function ButtonFields({ block, onChange }: { block: { label: string; href: string }; onChange: (patch: { label?: string; href?: string }) => void }) {
  return (
    <>
      <Text label="Button label" value={block.label} onChange={(label) => onChange({ label })} />
      <Text label="Button link" value={block.href} onChange={(href) => onChange({ href })} hint="A path such as /contact, or a full address." />
    </>
  );
}

function Heading({ value, onChange }: { value: string; onChange: (heading: string) => void }) {
  return <Text label="Heading" value={value} onChange={onChange} />;
}

/** The fields for one block. Text can also be typed straight onto the page. */
export function BlockFields({ block, onChange }: { block: Block; onChange: (block: Block) => void }) {
  switch (block.type) {
    case "hero":
      return (
        <>
          <Heading value={block.heading} onChange={(heading) => onChange({ ...block, heading })} />
          <LongText label="Text" value={block.body} onChange={(body) => onChange({ ...block, body })} />
          <ButtonFields block={block} onChange={(patch) => onChange({ ...block, ...patch })} />
          <ImageField label="Background image" value={block.imageUrl} onChange={(imageUrl) => onChange({ ...block, imageUrl })} />
        </>
      );
    case "split":
      return (
        <>
          <Heading value={block.heading} onChange={(heading) => onChange({ ...block, heading })} />
          <LongText label="Text" value={block.body} onChange={(body) => onChange({ ...block, body })} />
          <ButtonFields block={block} onChange={(patch) => onChange({ ...block, ...patch })} />
          <ImageField label="Image" value={block.imageUrl} onChange={(imageUrl) => onChange({ ...block, imageUrl })} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={block.flip} onChange={(event) => onChange({ ...block, flip: event.target.checked })} />
            Put the image on the right
          </label>
        </>
      );
    case "text":
      return (
        <>
          <Heading value={block.heading} onChange={(heading) => onChange({ ...block, heading })} />
          <LongText label="Text" value={block.body} onChange={(body) => onChange({ ...block, body })} />
        </>
      );
    case "richtext":
      return <RichTextEditor label="Formatted text" value={block.html} onChange={(html) => onChange({ ...block, html })} />;
    case "image":
      return (
        <>
          <ImageField label="Image" value={block.url} onChange={(url) => onChange({ ...block, url })} />
          <Text label="Description" value={block.alt} onChange={(alt) => onChange({ ...block, alt })} hint="For people who cannot see the image." />
          <Text label="Link" value={block.href} onChange={(href) => onChange({ ...block, href })} hint="Optional." />
        </>
      );
    case "banner":
      return (
        <>
          <Heading value={block.heading} onChange={(heading) => onChange({ ...block, heading })} />
          <LongText label="Text" value={block.body} onChange={(body) => onChange({ ...block, body })} />
          <ButtonFields block={block} onChange={(patch) => onChange({ ...block, ...patch })} />
        </>
      );
    case "video":
      return (
        <>
          <Heading value={block.heading} onChange={(heading) => onChange({ ...block, heading })} />
          <Text label="YouTube link" value={block.url} onChange={(url) => onChange({ ...block, url })} />
        </>
      );
    case "cards":
      return (
        <>
          <Heading value={block.heading} onChange={(heading) => onChange({ ...block, heading })} />
          <Rows
            label="card"
            items={block.items}
            blank={{ title: "New card", body: "", imageUrl: "", href: "" }}
            onChange={(items) => onChange({ ...block, items })}
            render={(item, update) => (
              <>
                <Input aria-label="Card title" placeholder="Title" value={item.title} onChange={(event) => update({ title: event.target.value })} />
                <Textarea aria-label="Card text" placeholder="Text" rows={2} value={item.body} onChange={(event) => update({ body: event.target.value })} />
                <ImageField label="Card image" value={item.imageUrl} onChange={(imageUrl) => update({ imageUrl })} />
                <Input aria-label="Card link" placeholder="Link (optional)" value={item.href} onChange={(event) => update({ href: event.target.value })} />
              </>
            )}
          />
        </>
      );
    case "gallery":
      return (
        <>
          <Heading value={block.heading} onChange={(heading) => onChange({ ...block, heading })} />
          <Rows
            label="image"
            items={block.images}
            blank={{ url: "", alt: "" }}
            onChange={(images) => onChange({ ...block, images })}
            render={(item, update) => (
              <>
                <ImageField label="Gallery image" value={item.url} onChange={(url) => update({ url })} />
                <Input aria-label="Image description" placeholder="Description" value={item.alt} onChange={(event) => update({ alt: event.target.value })} />
              </>
            )}
          />
        </>
      );
    case "sponsors":
      return (
        <>
          <Heading value={block.heading} onChange={(heading) => onChange({ ...block, heading })} />
          <Rows
            label="sponsor"
            items={block.items}
            blank={{ name: "", imageUrl: "", href: "" }}
            onChange={(items) => onChange({ ...block, items })}
            render={(item, update) => (
              <>
                <Input aria-label="Sponsor name" placeholder="Name" value={item.name} onChange={(event) => update({ name: event.target.value })} />
                <ImageField label="Sponsor logo" value={item.imageUrl} onChange={(imageUrl) => update({ imageUrl })} />
                <Input aria-label="Sponsor link" placeholder="Link (optional)" value={item.href} onChange={(event) => update({ href: event.target.value })} />
              </>
            )}
          />
        </>
      );
    case "quote":
      return (
        <>
          <LongText label="Quote" value={block.text} onChange={(text) => onChange({ ...block, text })} />
          <Text label="Who said it" value={block.author} onChange={(author) => onChange({ ...block, author })} />
        </>
      );
    case "faq":
      return (
        <>
          <Heading value={block.heading} onChange={(heading) => onChange({ ...block, heading })} />
          <Rows
            label="question"
            items={block.items}
            blank={{ question: "New question", answer: "" }}
            onChange={(items) => onChange({ ...block, items })}
            render={(item, update) => (
              <>
                <Input aria-label="Question" value={item.question} onChange={(event) => update({ question: event.target.value })} />
                <Textarea aria-label="Answer" rows={2} value={item.answer} onChange={(event) => update({ answer: event.target.value })} />
              </>
            )}
          />
        </>
      );
    case "stats":
      return (
        <>
          <Heading value={block.heading} onChange={(heading) => onChange({ ...block, heading })} />
          <Rows
            label="number"
            items={block.items}
            blank={{ value: "100", label: "What it counts" }}
            onChange={(items) => onChange({ ...block, items })}
            render={(item, update) => (
              <>
                <Input aria-label="Number" value={item.value} onChange={(event) => update({ value: event.target.value })} />
                <Input aria-label="What it counts" value={item.label} onChange={(event) => update({ label: event.target.value })} />
              </>
            )}
          />
        </>
      );
    case "pricing":
      return (
        <>
          <Heading value={block.heading} onChange={(heading) => onChange({ ...block, heading })} />
          <Rows
            label="plan"
            items={block.plans}
            blank={{ name: "New plan", price: "", features: "", label: "", href: "", highlight: false }}
            onChange={(plans) => onChange({ ...block, plans })}
            render={(item, update) => (
              <>
                <Input aria-label="Plan name" placeholder="Name" value={item.name} onChange={(event) => update({ name: event.target.value })} />
                <Input aria-label="Price" placeholder="Price" value={item.price} onChange={(event) => update({ price: event.target.value })} />
                <Textarea aria-label="What is included" placeholder="One benefit on each line" rows={3} value={item.features} onChange={(event) => update({ features: event.target.value })} />
                <Input aria-label="Plan button label" placeholder="Button label" value={item.label} onChange={(event) => update({ label: event.target.value })} />
                <Input aria-label="Plan button link" placeholder="Button link" value={item.href} onChange={(event) => update({ href: event.target.value })} />
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4 accent-primary" checked={item.highlight} onChange={(event) => update({ highlight: event.target.checked })} />
                  Highlight this plan
                </label>
              </>
            )}
          />
        </>
      );
    case "links":
      return (
        <>
          <Heading value={block.heading} onChange={(heading) => onChange({ ...block, heading })} />
          <Rows
            label="button"
            items={block.items}
            blank={{ label: "New button", href: "/" }}
            onChange={(items) => onChange({ ...block, items })}
            render={(item, update) => (
              <>
                <Input aria-label="Button label" value={item.label} onChange={(event) => update({ label: event.target.value })} />
                <Input aria-label="Button link" value={item.href} onChange={(event) => update({ href: event.target.value })} />
              </>
            )}
          />
        </>
      );
    case "support":
      return (
        <>
          <Heading value={block.heading} onChange={(heading) => onChange({ ...block, heading })} />
          <LongText label="Message" value={block.body} onChange={(body) => onChange({ ...block, body })} />
          <Rows
            label="donation link"
            items={block.links}
            blank={{ label: "Donate", href: "" }}
            onChange={(links) => onChange({ ...block, links })}
            render={(item, update) => (
              <>
                <Input aria-label="Link label" placeholder="Donate with PayPal" value={item.label} onChange={(event) => update({ label: event.target.value })} />
                <Input aria-label="Link address" placeholder="https://" value={item.href} onChange={(event) => update({ href: event.target.value })} />
              </>
            )}
          />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={block.goal.show} onChange={(event) => onChange({ ...block, goal: { ...block.goal, show: event.target.checked } })} />
            Show a fundraising goal
          </label>
          {block.goal.show && (
            <>
              <div className="grid grid-cols-[5rem_minmax(0,1fr)_minmax(0,1fr)] gap-2">
                <Field label="Currency">
                  <Input maxLength={4} value={block.goal.currency} onChange={(event) => onChange({ ...block, goal: { ...block.goal, currency: event.target.value } })} />
                </Field>
                <Field label="Raised">
                  <Input type="number" min={0} value={block.goal.raised} onChange={(event) => onChange({ ...block, goal: { ...block.goal, raised: Math.max(0, Number(event.target.value) || 0) } })} />
                </Field>
                <Field label="Goal">
                  <Input type="number" min={0} value={block.goal.target} onChange={(event) => onChange({ ...block, goal: { ...block.goal, target: Math.max(0, Number(event.target.value) || 0) } })} />
                </Field>
              </div>
              <Text label="Note under the goal" value={block.goal.note} onChange={(note) => onChange({ ...block, goal: { ...block.goal, note } })} hint="Update the amount raised yourself. Auvyra never handles payments." />
            </>
          )}
        </>
      );
    case "countdown":
      return (
        <>
          <Heading value={block.heading} onChange={(heading) => onChange({ ...block, heading })} />
          <Field label="Count down to">
            <Input type="datetime-local" value={block.target ? toLocalInput(block.target) : ""} onChange={(event) => onChange({ ...block, target: fromLocalInput(event.target.value) })} />
          </Field>
          <Text label="Text when it is over" value={block.doneText} onChange={(doneText) => onChange({ ...block, doneText })} />
        </>
      );
    case "map":
      return (
        <>
          <Heading value={block.heading} onChange={(heading) => onChange({ ...block, heading })} />
          <Text label="Address" value={block.query} onChange={(query) => onChange({ ...block, query })} hint="Loads from Google Maps when someone opens the page." />
        </>
      );
    case "embed":
      return (
        <>
          <Heading value={block.heading} onChange={(heading) => onChange({ ...block, heading })} />
          <LongText label="Embed code" rows={6} value={block.html} onChange={(html) => onChange({ ...block, html })} hint="Runs in a sealed frame, so it cannot touch the rest of your site." />
          <Field label="Height in pixels">
            <Input type="number" min={60} max={1200} value={block.height} onChange={(event) => onChange({ ...block, height: Math.min(1200, Math.max(60, Number(event.target.value) || 60)) })} />
          </Field>
        </>
      );
    case "divider":
      return (
        <Field label="Style">
          <Select value={block.line ? "line" : "accent"} onChange={(event) => onChange({ ...block, line: event.target.value === "line" })}>
            <option value="line">Thin line</option>
            <option value="accent">Short accent</option>
          </Select>
        </Field>
      );
    case "spacer":
      return (
        <Field label="Size">
          <Select value={block.size} onChange={(event) => onChange({ ...block, size: event.target.value as typeof block.size })}>
            <option value="small">Small</option>
            <option value="medium">Medium</option>
            <option value="large">Large</option>
          </Select>
        </Field>
      );
    case "widget":
      return (
        <Field label="Feature">
          <Select value={block.kind} onChange={(event) => onChange({ ...block, kind: event.target.value as WidgetKind })}>
            {(Object.keys(WIDGET_KINDS) as WidgetKind[]).map((kind) => (
              <option key={kind} value={kind}>
                {WIDGET_KINDS[kind]}
              </option>
            ))}
          </Select>
        </Field>
      );
  }
}

function ColorInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field label={label} hint="Leave empty to follow the theme.">
      <span className="flex gap-2">
        <Input type="color" aria-label={`${label} picker`} className="w-12 shrink-0 p-1" value={value || "#000000"} onChange={(event) => onChange(event.target.value)} />
        <Input aria-label={`${label} value`} maxLength={7} placeholder="#000000" value={value} onChange={(event) => onChange(event.target.value)} />
      </span>
    </Field>
  );
}

/** Who sees a section and when. Sections and blocks share these. */
export function VisibilityFields({ value, onChange }: { value: Pick<BlockStyle, "hideOn" | "showFrom" | "showUntil">; onChange: (patch: Partial<Pick<BlockStyle, "hideOn" | "showFrom" | "showUntil">>) => void }) {
  return (
    <>
      <Field label="Show on">
        <Select value={value.hideOn} onChange={(event) => onChange({ hideOn: event.target.value as BlockStyle["hideOn"] })}>
          <option value="none">Every device</option>
          <option value="phone">Computers and tablets only</option>
          <option value="desktop">Phones only</option>
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Show from">
          <Input type="date" value={value.showFrom} onChange={(event) => onChange({ showFrom: event.target.value })} />
        </Field>
        <Field label="Show until">
          <Input type="date" value={value.showUntil} onChange={(event) => onChange({ showUntil: event.target.value })} />
        </Field>
      </div>
    </>
  );
}

export function BlockStyleFields({ style, onChange, onPage }: { style: BlockStyle; onChange: (style: BlockStyle) => void; onPage: boolean }) {
  const [more, setMore] = useState(false);
  const patch = (fields: Partial<BlockStyle>) => onChange({ ...style, ...fields });
  return (
    <div className="grid gap-3 border-t border-border pt-3">
      <p className="text-xs font-medium tracking-wide text-muted uppercase">Design</p>
      {onPage && (
        <Field label="Place on the page">
          <Select value={style.placement} onChange={(event) => patch({ placement: event.target.value as BlockStyle["placement"] })}>
            <option value="above">Above the page&apos;s content</option>
            <option value="below">Below the page&apos;s content</option>
          </Select>
        </Field>
      )}
      <Field label="Background">
        <Select value={style.background} onChange={(event) => patch({ background: event.target.value as BlockStyle["background"] })}>
          <option value="none">None</option>
          <option value="surface">Soft panel</option>
          <option value="primary">Brand color</option>
          <option value="accent">Accent color</option>
          <option value="custom">Your own color</option>
        </Select>
      </Field>
      {style.background === "custom" && <ColorInput label="Background color" value={style.backgroundColor} onChange={(backgroundColor) => patch({ backgroundColor })} />}
      <ImageField label="Background image" value={style.imageUrl} onChange={(imageUrl) => patch({ imageUrl })} />
      {style.imageUrl && (
        <Field label={`Darken the image: ${style.overlay}%`}>
          <input type="range" min={0} max={90} step={5} value={style.overlay} className="w-full accent-primary" onChange={(event) => patch({ overlay: Number(event.target.value) })} />
        </Field>
      )}
      <Field label="Alignment">
        <Select value={style.align} onChange={(event) => patch({ align: event.target.value as BlockStyle["align"] })}>
          <option value="left">Left</option>
          <option value="center">Centered</option>
        </Select>
      </Field>
      <Field label="Space around">
        <Select value={style.padding} onChange={(event) => patch({ padding: event.target.value as BlockStyle["padding"] })}>
          <option value="none">None</option>
          <option value="normal">Some</option>
          <option value="large">Lots</option>
        </Select>
      </Field>
      <Button type="button" variant="ghost" size="sm" className="w-fit" aria-expanded={more} onClick={() => setMore(!more)}>
        {more ? "Fewer options" : "More options"}
      </Button>
      {more && (
        <>
          <Field label="Width">
            <Select value={style.width} onChange={(event) => patch({ width: event.target.value as BlockStyle["width"] })}>
              <option value="normal">Full column</option>
              <option value="narrow">Narrow</option>
            </Select>
          </Field>
          <ColorInput label="Text color" value={style.textColor} onChange={(textColor) => patch({ textColor })} />
          <Field label="Animation">
            <Select value={style.animation} onChange={(event) => patch({ animation: event.target.value as BlockStyle["animation"] })}>
              <option value="none">None</option>
              <option value="rise">Rise in as it scrolls into view</option>
              <option value="fade">Fade in as it scrolls into view</option>
            </Select>
          </Field>
          <VisibilityFields value={style} onChange={patch} />
          <Field label="Link name" hint="Lets a menu link jump here, as /page#name.">
            <Input maxLength={60} value={style.anchor} onChange={(event) => patch({ anchor: event.target.value })} />
          </Field>
        </>
      )}
    </div>
  );
}

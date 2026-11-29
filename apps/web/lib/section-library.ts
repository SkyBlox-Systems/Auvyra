import { DEFAULT_BLOCK_STYLE, WIDGET_KINDS, type Block, type WidgetKind } from "./site-config";

export interface SectionTemplate {
  id: string;
  label: string;
  block: Block;
}

const plain: Block["style"] = DEFAULT_BLOCK_STYLE;
const centered: Block["style"] = { ...DEFAULT_BLOCK_STYLE, align: "center", padding: "normal" };
const tinted: Block["style"] = { ...DEFAULT_BLOCK_STYLE, background: "surface", align: "center", padding: "large" };
const bold: Block["style"] = { ...DEFAULT_BLOCK_STYLE, background: "primary", align: "center", padding: "large" };
const risen: Block["style"] = { ...DEFAULT_BLOCK_STYLE, animation: "rise" };

const PLAN_TEXT = "Your first benefit\nYour second benefit\nYour third benefit";

const widget = (kind: WidgetKind, style: Block["style"] = plain): SectionTemplate => ({ id: kind, label: WIDGET_KINDS[kind], block: { type: "widget", style, kind } });

const cards = (titles: string[]) => titles.map((title) => ({ title, body: "Say something about this here.", imageUrl: "", href: "" }));

/** The ready-made designs in the Add panel. Every word is placeholder text for a station to change. */
export const SECTION_LIBRARY: { category: string; templates: SectionTemplate[] }[] = [
  {
    category: "Welcome",
    templates: [
      { id: "hero-plain", label: "Big welcome", block: { type: "hero", style: plain, heading: "Welcome to the station", body: "The music you love, all day long.", label: "Listen live", href: "/listen", imageUrl: "" } },
      { id: "hero-bold", label: "Bold welcome", block: { type: "hero", style: bold, heading: "Tune in now", body: "Live shows and non-stop music.", label: "Listen live", href: "/listen", imageUrl: "" } },
      { id: "hero-tinted", label: "Soft welcome", block: { type: "hero", style: tinted, heading: "Your station, your sound", body: "Find out what is on today.", label: "See the schedule", href: "/schedule", imageUrl: "" } },
    ],
  },
  {
    category: "About",
    templates: [
      { id: "split-left", label: "Image on the left", block: { type: "split", style: plain, heading: "About us", body: "Tell listeners who you are and what makes your station different.", label: "Meet the team", href: "/presenters", imageUrl: "", flip: false } },
      { id: "split-right", label: "Image on the right", block: { type: "split", style: plain, heading: "Our story", body: "How did the station begin? Where are you heading?", label: "", href: "", imageUrl: "", flip: true } },
      { id: "text-plain", label: "Text", block: { type: "text", style: plain, heading: "A few words", body: "Write anything you like here." } },
      { id: "text-centered", label: "Centered text", block: { type: "text", style: centered, heading: "A few words", body: "Write anything you like here." } },
      { id: "richtext", label: "Formatted text", block: { type: "richtext", style: plain, html: "<h2>A heading</h2><p>Write with <strong>bold text</strong>, links and lists.</p>" } },
      {
        id: "stats",
        label: "Big numbers",
        block: {
          type: "stats",
          style: centered,
          heading: "The station in numbers",
          items: [
            { value: "24/7", label: "Live on air" },
            { value: "12", label: "Presenters" },
            { value: "2010", label: "On air since" },
          ],
        },
      },
    ],
  },
  {
    category: "Promotion",
    templates: [
      { id: "banner-card", label: "Card with button", block: { type: "banner", style: plain, heading: "Advertise with us", body: "Reach our listeners with your message.", label: "Get in touch", href: "/contact" } },
      { id: "banner-bold", label: "Bold call to action", block: { type: "hero", style: bold, heading: "Join the team", body: "We are always looking for new voices.", label: "Apply now", href: "/apply", imageUrl: "" } },
      {
        id: "support",
        label: "Support the station",
        block: {
          type: "support",
          style: tinted,
          heading: "Support the station",
          body: "We are run by volunteers. If you enjoy what you hear, help keep us on air.",
          links: [{ label: "Donate", href: "" }],
          goal: { show: true, raised: 0, target: 500, currency: "£", note: "Raised so far this year" },
        },
      },
      { id: "sponsors", label: "Sponsors", block: { type: "sponsors", style: centered, heading: "Our sponsors", items: [] } },
      {
        id: "pricing",
        label: "Advertising rates",
        block: {
          type: "pricing",
          style: plain,
          heading: "Advertise with us",
          plans: [
            { name: "Starter", price: "£50", features: PLAN_TEXT, label: "Get in touch", href: "/contact", highlight: false },
            { name: "Sponsor a show", price: "£200", features: PLAN_TEXT, label: "Get in touch", href: "/contact", highlight: true },
            { name: "Station partner", price: "£500", features: PLAN_TEXT, label: "Get in touch", href: "/contact", highlight: false },
          ],
        },
      },
      { id: "countdown", label: "Countdown", block: { type: "countdown", style: tinted, heading: "Something big is coming", target: "", doneText: "It is here!" } },
      {
        id: "links",
        label: "Row of buttons",
        block: {
          type: "links",
          style: centered,
          heading: "",
          items: [
            { label: "Listen live", href: "/listen" },
            { label: "See the schedule", href: "/schedule" },
          ],
        },
      },
    ],
  },
  {
    category: "Team and features",
    templates: [
      { id: "cards-three", label: "Three cards", block: { type: "cards", style: plain, heading: "What we do", items: cards(["Live shows", "Local news", "Community events"]) } },
      { id: "cards-four", label: "Four cards", block: { type: "cards", style: centered, heading: "Meet the team", items: cards(["Presenter one", "Presenter two", "Presenter three", "Presenter four"]) } },
      { id: "cards-rise", label: "Cards that rise in", block: { type: "cards", style: risen, heading: "What is on", items: cards(["Breakfast", "Drive time", "Late night"]) } },
    ],
  },
  {
    category: "Media",
    templates: [
      { id: "image", label: "Image", block: { type: "image", style: plain, url: "", alt: "", href: "" } },
      { id: "gallery", label: "Gallery", block: { type: "gallery", style: plain, heading: "Gallery", images: [] } },
      { id: "video", label: "YouTube video", block: { type: "video", style: plain, heading: "Watch", url: "" } },
      { id: "map", label: "Map", block: { type: "map", style: plain, heading: "Find us", query: "" } },
      { id: "embed", label: "Embed code", block: { type: "embed", style: plain, heading: "", html: "", height: 320 } },
    ],
  },
  {
    category: "Testimonials",
    templates: [
      { id: "quote", label: "Quote", block: { type: "quote", style: centered, text: "The best station around.", author: "A happy listener" } },
      { id: "quote-tinted", label: "Quote on a panel", block: { type: "quote", style: tinted, text: "I have it on every morning.", author: "A happy listener" } },
    ],
  },
  {
    category: "Help",
    templates: [
      {
        id: "faq",
        label: "Questions and answers",
        block: {
          type: "faq",
          style: plain,
          heading: "Questions",
          items: [
            { question: "How do I listen?", answer: "Press play at the top of any page." },
            { question: "Can I request a song?", answer: "Yes. Head to the requests page and pick a track." },
          ],
        },
      },
    ],
  },
  {
    category: "Radio",
    templates: [widget("listen", centered), widget("now-playing"), widget("next-show"), widget("schedule-today"), widget("recent-tracks"), widget("top-tracks"), widget("requests", centered), widget("podcasts"), widget("presenters")],
  },
  {
    category: "Community",
    templates: [widget("chat"), widget("polls"), widget("competitions"), widget("events"), widget("shoutout"), widget("shoutout-wall"), widget("newsletter"), widget("contact")],
  },
  {
    category: "Stories",
    templates: [widget("latest-news"), widget("latest-articles"), widget("most-read")],
  },
  {
    category: "Layout",
    templates: [
      { id: "spacer-small", label: "Small space", block: { type: "spacer", style: plain, size: "small" } },
      { id: "spacer-large", label: "Large space", block: { type: "spacer", style: plain, size: "large" } },
      { id: "divider", label: "Line", block: { type: "divider", style: plain, line: true } },
      { id: "divider-accent", label: "Short accent", block: { type: "divider", style: centered, line: false } },
    ],
  },
];

export const findTemplate = (id: string) => SECTION_LIBRARY.flatMap((group) => group.templates).find((template) => template.id === id);

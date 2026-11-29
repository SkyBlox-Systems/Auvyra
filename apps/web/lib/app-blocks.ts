import { sanitizeRichText } from "./sanitize";

/**
 * A news story's body as simple blocks the mobile app draws itself, so stories open inside the app
 * rather than in a browser. Posts are HTML from the rich-text editor, limited to the tags
 * sanitizeRichText allows; inline formatting (bold, links and so on) becomes plain text.
 */
export type ArticleBlock =
  | { type: "heading"; text: string }
  | { type: "paragraph"; text: string }
  | { type: "quote"; text: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "image"; url: string; alt: string }
  | { type: "code"; text: string }
  | { type: "rule" };

const MAX_BLOCKS = 300;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };

function decode(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&([a-z0-9#]+);/gi, (match, name: string) => ENTITIES[name.toLowerCase()] ?? match);
}

/** The words of some HTML: line breaks kept, tags gone, spaces tidied. */
function textOf(html: string): string {
  return decode(html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""))
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();
}

function attribute(tag: string, name: string): string {
  const match = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag);
  return decode(match?.[2] ?? match?.[3] ?? "");
}

export function articleBlocks(html: string, absolute: (url: string) => string | null = (url) => url): ArticleBlock[] {
  const clean = sanitizeRichText(html);
  const blocks: ArticleBlock[] = [];
  const image = (tag: string) => {
    const url = absolute(attribute(tag, "src"));
    if (url) blocks.push({ type: "image", url, alt: attribute(tag, "alt") });
  };

  const pattern = /<(h[2-4]|p|blockquote|ul|ol|pre)\b[^>]*>([\s\S]*?)<\/\1>|<img\b[^>]*>|<hr\b[^>]*>/gi;
  for (const match of clean.matchAll(pattern)) {
    if (blocks.length >= MAX_BLOCKS) break;
    const [whole, tag, inner = ""] = match;
    const name = tag?.toLowerCase();
    if (!name) {
      if (/^<img/i.test(whole)) image(whole);
      else blocks.push({ type: "rule" });
      continue;
    }
    if (name === "ul" || name === "ol") {
      const items = [...inner.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((item) => textOf(item[1] ?? "")).filter(Boolean);
      if (items.length) blocks.push({ type: "list", ordered: name === "ol", items });
      continue;
    }
    // Pictures inside a paragraph stand on their own, after its words.
    const pictures = [...inner.matchAll(/<img\b[^>]*>/gi)].map((picture) => picture[0]);
    const text = name === "pre" ? decode(inner.replace(/<[^>]+>/g, "")).replace(/^\n+|\n+$/g, "") : textOf(inner);
    if (text) {
      if (name === "p") blocks.push({ type: "paragraph", text });
      else if (name === "blockquote") blocks.push({ type: "quote", text });
      else if (name === "pre") blocks.push({ type: "code", text });
      else blocks.push({ type: "heading", text });
    }
    for (const picture of pictures) image(picture);
  }
  return blocks;
}

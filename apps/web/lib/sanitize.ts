import sanitize from "sanitize-html";

const options: sanitize.IOptions = {
  allowedTags: ["p", "br", "h2", "h3", "h4", "strong", "em", "u", "s", "blockquote", "ul", "ol", "li", "a", "img", "code", "pre", "hr"],
  allowedAttributes: {
    a: ["href", "title", "target", "rel"],
    img: ["src", "alt", "title"],
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesByTag: { img: ["http", "https"] },
  allowProtocolRelative: false,
  transformTags: {
    a: (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, rel: "noopener noreferrer nofollow" },
    }),
  },
};

/**
 * Every rich-text body passes through here when saved and again when rendered,
 * so stored content from an older version or another tool cannot execute.
 */
export function sanitizeRichText(html: string): string {
  return sanitize(html, options);
}

import { Fragment, type ReactNode } from "react";

const DOCS = "https://docs.auvyra.org";

/** Where a changelog link may go: Auvyra's own docs and website, and nowhere else. */
function safeHref(href: string): string | null {
  if (href.startsWith("/docs/")) return `${DOCS}${href.slice("/docs".length)}`;
  try {
    const url = new URL(href);
    return url.protocol === "https:" && (url.hostname === "docs.auvyra.org" || url.hostname === "auvyra.org" || url.hostname === "github.com") ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * One line of the changelog, with the little Markdown it uses: **bold**, `code` and [links](...).
 * Built as React elements, never as HTML, so nothing in the file can run on the page.
 */
export function ChangelogText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  const pattern = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    if (match[1] !== undefined) parts.push(<strong key={at} className="font-medium text-foreground">{match[1]}</strong>);
    else if (match[2] !== undefined) parts.push(<code key={at} className="rounded bg-elevated px-1 py-0.5 font-mono text-xs">{match[2]}</code>);
    else {
      const href = safeHref(match[4] ?? "");
      parts.push(
        href ? (
          <a key={at} href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            {match[3]}
          </a>
        ) : (
          <Fragment key={at}>{match[3]}</Fragment>
        ),
      );
    }
    last = at + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

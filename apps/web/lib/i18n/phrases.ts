// Finds every English phrase the public website can show, by reading its source. The translation
// test checks each language has all of them, so nothing new slips through untranslated.
// Node only: it reads files. Used by tests and by scripts, never by the website itself.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB = fileURLToPath(new URL("../..", import.meta.url));

/** Where the public website's own wording lives. */
const SOURCES = ["app/(station)", "app/embed", "app/discord-activity", "components/station", "lib/account-benefits.ts"];

/** Services whose messages reach visitors through the website's forms. */
const SERVICES = ["lib/services/community.ts", "lib/services/accounts.ts", "lib/services/contact.ts", "lib/services/applications.ts", "lib/services/chat.ts", "lib/services/radio.ts", "lib/listener-features.ts"];

function files(entry: string): string[] {
  const full = path.join(WEB, entry);
  if (statSync(full).isFile()) return [full];
  return readdirSync(full).flatMap((name) => files(path.join(entry, name)));
}

const isSource = (file: string) => /\.(tsx?|mts)$/.test(file) && !/\.test\./.test(file) && !file.includes(`${path.sep}builder-bridge.tsx`);

// JSX writes some characters as entities, and strings escape quotes. The page shows the plain characters.
const unescape = (text: string) =>
  text
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/\\\\/g, "\\");

/** Names that stay as they are in every language, and words that only feed search engines. */
const NOT_PHRASES = new Set(["Apple Music", "Spotify", "YouTube", "Facebook", "WhatsApp", "X", "Auvyra", "NewsArticle", "Article", "Event", "Organization", "Person", "Place", "RadioStation"]);

/** Shown on the site, but written where the patterns can't see them: the menu a station starts with, and the countdown. */
const ALSO = ["Listen", "Schedule", "Presenters", "News", "Articles", "Recently Played", "Join the team", "Contact", "Requests", "Top Tracks", "Events", "Competitions", "Polls", "Days", "Hours", "Mins", "Secs"];

/** Phrases written as t("…"). */
const CALLS = /\bt\(\s*"((?:[^"\\]|\\.)*)"/g;
/** Plain-text props the shared parts translate themselves: section titles, link labels, headings. */
const PROPS = /(?<![-\w])(?:title|linkLabel|description|heading|label|doneText|empty)=\s*"([^"]+)"/g;
/** Defaults after `||`, `??` or in a ternary, such as settings.title || "Schedule". */
const DEFAULTS = /(?:\|\||\?\?|\?|:)\s*"([A-Z][^"]*[a-z][^"]*)"/g;
/** Text written straight into <EmptyNote>. */
const EMPTY = /<EmptyNote>([^<{]+)<\/EmptyNote>/g;
/** Problems a component keeps and translates when it shows them. */
const PROBLEMS = /(?:\bsetProblem\(|\bsetError\(|\boff\(|\breport\("error",)\s*"([^"]+)"/g;
/** Strings in objects the pages translate on the way out: titles, labels, notes, empty texts. */
const FIELDS = /\b(?:title|label|empty|text|description):\s*"([A-Z][^"]*)"/g;

/** Messages and field errors in services. */
const MESSAGES = /\b(?:message|error):\s*"((?:[^"\\]|\\.)*)"|\b(?:min|max|email|regex|refine|length|url|trim)\([^)"]*"((?:[^"\\]|\\.)*)"/g;

function collect(pattern: RegExp, text: string, into: Set<string>) {
  for (const match of text.matchAll(pattern)) {
    const phrase = match[1] ?? match[2];
    if (phrase && /[a-z]/i.test(phrase) && !/^[a-z-]+$/.test(phrase) && !phrase.startsWith("/") && !/^https?:/.test(phrase)) into.add(unescape(phrase));
  }
}

/** Every phrase, sorted, so the list is the same each time. */
export function websitePhrases(): string[] {
  const found = new Set<string>();
  for (const file of SOURCES.flatMap(files).filter(isSource)) {
    const text = readFileSync(file, "utf8");
    for (const pattern of [CALLS, PROPS, DEFAULTS, EMPTY, FIELDS, PROBLEMS]) collect(pattern, text, found);
  }
  for (const file of SERVICES.flatMap(files)) collect(MESSAGES, readFileSync(file, "utf8"), found);
  for (const phrase of ALSO) found.add(phrase);
  return [...new Set([...found].map((phrase) => phrase.trim().replace(/\s+/g, " ")))].filter((phrase) => phrase && !NOT_PHRASES.has(phrase)).sort();
}

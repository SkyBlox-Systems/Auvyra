import { emptyBundle, minutesBetween, parseDays, parseTime, webAddress, type ImportBundle, type ImportedPost, type ImportedShow, type ImportKind } from "./types";

/**
 * Spreadsheets, for moving from any dashboard: save a sheet as CSV, one row per presenter, show,
 * story or subscriber, with a heading row. Headings are matched loosely ("Show", "Show name" and
 * "Title" all work), and commas, semicolons or tabs can separate the columns.
 */

/** Rows of cells. Quotes, doubled quotes and line breaks inside quotes are handled as Excel writes them. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const firstLine = source.split(/\r?\n/, 1)[0] ?? "";
  const outside = firstLine.replace(/"[^"]*"/g, "");
  const delimiter = [",", ";", "\t"].map((mark) => ({ mark, count: outside.split(mark).length - 1 })).sort((a, b) => b.count - a.count)[0]!.mark;

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]!;
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') quoted = false;
      else cell += character;
    } else if (character === '"' && cell === "") quoted = true;
    else if (character === delimiter) {
      row.push(cell);
      cell = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += character;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((value) => value.trim() !== ""));
}

const normal = (heading: string) => heading.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The headings each field answers to, after lower-casing and removing spaces and punctuation. */
const FIELDS = {
  name: ["name", "presenter", "presentername", "dj", "djname", "host", "hostname", "title"],
  showName: ["show", "showname", "programme", "programmename", "program", "programname", "name", "title"],
  bio: ["bio", "biography", "about", "description", "profile"],
  photo: ["photo", "photourl", "picture", "image", "imageurl", "avatar", "headshot", "artwork", "artworkurl", "logo"],
  djNames: ["djnames", "djaccount", "djaccounts", "djlogin", "streamer", "streamername", "azuracast", "liveas", "goesliveas"],
  description: ["description", "about", "details", "summary", "blurb"],
  presenters: ["presenters", "presenter", "hosts", "host", "djs", "dj", "presentedby", "with"],
  days: ["days", "day", "weekday", "weekdays", "on", "when"],
  start: ["start", "starttime", "starts", "from", "time", "begins"],
  end: ["end", "endtime", "ends", "until", "to", "finish"],
  length: ["length", "duration", "minutes", "mins", "lengthminutes", "durationminutes"],
  timezone: ["timezone", "tz", "zone"],
  title: ["title", "headline", "name", "subject"],
  body: ["body", "content", "text", "story", "article", "html", "post"],
  date: ["date", "published", "publishedat", "publishdate", "posted", "created", "dateposted"],
  category: ["category", "categories", "section", "tag"],
  slug: ["slug", "permalink", "url", "path"],
  email: ["email", "emailaddress", "mail", "address"],
  consented: ["consented", "consentedat", "subscribed", "subscribedat", "signedup", "optin", "optedin", "date", "joined"],
} as const;

type Field = keyof typeof FIELDS;

/** Which column holds each field, by the earliest matching synonym. */
function columns(headings: string[], wanted: Field[]): Partial<Record<Field, number>> {
  const found: Partial<Record<Field, number>> = {};
  const taken = new Set<number>();
  for (const field of wanted) {
    for (const synonym of FIELDS[field]) {
      const index = headings.findIndex((heading, at) => !taken.has(at) && normal(heading) === synonym);
      if (index >= 0) {
        found[field] = index;
        taken.add(index);
        break;
      }
    }
  }
  return found;
}

/** What a sheet most likely holds, from its headings. */
export function guessKind(headings: string[]): ImportKind {
  const names = new Set(headings.map(normal));
  const has = (field: Field) => FIELDS[field].some((synonym) => names.has(synonym));
  if (has("email")) return "subscribers";
  if (has("days") || has("start")) return "shows";
  if (has("body")) return "news";
  return "presenters";
}

/** Dates as ISO (2026-11-30), or day first as written in the UK (30/11/2026). */
export function parseDate(value: string): Date | null {
  const text = value.trim();
  if (!text) return null;
  const dayFirst = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T](\d{1,2}):(\d{2}))?/.exec(text);
  if (dayFirst) {
    const [, day, month, year, hour = "12", minute = "00"] = dayFirst;
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute)));
    return date.getUTCDate() === Number(day) ? date : null;
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const split = (value: string) =>
  value
    .split(/[;,&|/]|\band\b/)
    .map((part) => part.trim())
    .filter(Boolean);

/** Plain text in a sheet becomes paragraphs; HTML is kept as it is. */
const toHtml = (text: string) =>
  /<[a-z][\s\S]*>/i.test(text)
    ? text
    : text
        .split(/\n{2,}/)
        .map((paragraph) => `<p>${paragraph.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>")}</p>`)
        .join("");

export function fromCsv(text: string, kind: ImportKind | "auto", fileName: string): ImportBundle {
  const rows = parseCsv(text);
  const bundle = emptyBundle(`a spreadsheet (${fileName})`);
  if (rows.length < 2) {
    bundle.warnings.push("The sheet needs a heading row and at least one row under it.");
    return bundle;
  }
  const [headings, ...body] = rows as [string[], ...string[][]];
  const chosen = kind === "auto" ? guessKind(headings) : kind;
  const cell = (row: string[], index: number | undefined) => (index === undefined ? "" : (row[index] ?? "").trim());
  const line = (index: number) => `Row ${index + 2}`;

  if (chosen === "presenters") {
    const at = columns(headings, ["name", "bio", "photo", "djNames"]);
    if (at.name === undefined) bundle.warnings.push('No "Name" column was found, so no presenters could be read.');
    else
      body.forEach((row, index) => {
        const name = cell(row, at.name);
        if (!name) return bundle.warnings.push(`${line(index)} has no name, so it was skipped.`);
        bundle.presenters.push({ name, bio: cell(row, at.bio), photoUrl: webAddress(cell(row, at.photo)), djNames: split(cell(row, at.djNames)) });
      });
  }

  if (chosen === "shows") {
    const at = columns(headings, ["showName", "description", "presenters", "days", "start", "end", "length", "photo", "timezone"]);
    const missing = (["showName", "days", "start"] as const).filter((field) => at[field] === undefined);
    if (missing.length > 0) bundle.warnings.push(`Shows need columns for the show's name, its days and its start time. Missing: ${missing.map((field) => ({ showName: "show name", days: "days", start: "start time" })[field]).join(", ")}.`);
    else {
      const byName = new Map<string, ImportedShow>();
      body.forEach((row, index) => {
        const name = cell(row, at.showName);
        const days = parseDays(cell(row, at.days));
        const start = parseTime(cell(row, at.start));
        const end = parseTime(cell(row, at.end));
        const length = Number(cell(row, at.length).replace(/[^\d.]/g, ""));
        const minutes = end && start ? minutesBetween(start, end) : length > 0 && length <= 1440 ? Math.round(length) : null;
        if (!name) return bundle.warnings.push(`${line(index)} has no show name, so it was skipped.`);
        if (days.length === 0) return bundle.warnings.push(`${line(index)} (${name}): the days "${cell(row, at.days)}" couldn't be read, so it was skipped.`);
        if (!start) return bundle.warnings.push(`${line(index)} (${name}): the start time "${cell(row, at.start)}" couldn't be read, so it was skipped.`);
        if (!minutes) return bundle.warnings.push(`${line(index)} (${name}) needs an end time or a length in minutes, so it was skipped.`);
        const show = byName.get(name.toLowerCase()) ?? { name, description: "", artworkUrl: null, presenters: [], slots: [], timezone: cell(row, at.timezone) || null };
        show.description ||= cell(row, at.description);
        show.artworkUrl ??= webAddress(cell(row, at.photo));
        for (const presenter of split(cell(row, at.presenters))) if (!show.presenters.includes(presenter)) show.presenters.push(presenter);
        for (const day of days) show.slots.push({ day, start, minutes });
        byName.set(name.toLowerCase(), show);
      });
      bundle.shows.push(...byName.values());
    }
  }

  if (chosen === "news" || chosen === "pages") {
    const at = columns(headings, ["title", "body", "date", "photo", "category", "slug"]);
    if (at.title === undefined) bundle.warnings.push('No "Title" column was found, so nothing could be read.');
    else
      body.forEach((row, index) => {
        const title = cell(row, at.title);
        if (!title) return bundle.warnings.push(`${line(index)} has no title, so it was skipped.`);
        const dateText = cell(row, at.date);
        const publishedAt = parseDate(dateText);
        if (dateText && !publishedAt) bundle.warnings.push(`${line(index)} (${title}): the date "${dateText}" couldn't be read, so today's date was used.`);
        const slug = cell(row, at.slug).replace(/\/+$/, "").split("/").pop() || null;
        const post: ImportedPost = { title, body: toHtml(cell(row, at.body)), publishedAt, imageUrl: webAddress(cell(row, at.photo)), category: cell(row, at.category) || null, slug };
        (chosen === "news" ? bundle.news : bundle.pages).push(post);
      });
  }

  if (chosen === "subscribers") {
    const at = columns(headings, ["email", "consented"]);
    if (at.email === undefined) bundle.warnings.push('No "Email" column was found, so no subscribers could be read.');
    else
      body.forEach((row, index) => {
        const email = cell(row, at.email).toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bundle.warnings.push(`${line(index)}: "${email}" isn't an email address, so it was skipped.`);
        const consented = parseDate(cell(row, at.consented));
        bundle.subscribers.push({ email, consentedAt: consented ? consented.toISOString() : null });
      });
  }

  return bundle;
}

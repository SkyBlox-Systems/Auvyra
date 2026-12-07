import sanitize from "sanitize-html";
import { getEnv } from "../env";

/**
 * Demo mode (AUVYRA_MODE=demo), for demo.auvyra.org. The station sets itself up with sample content
 * and a shared admin login, and goes back to that at the top of every hour. Anything that could
 * break the demo for the next visitor, reach other people, or put files on the server is locked.
 */
/** A made-up tag that marks what the link filter is taking out. */
const DROPPED = "auvyra-dropped";

export const isDemo = (): boolean => getEnv().AUVYRA_MODE === "demo";

/** The shared login, shown on the sign-in page. It's public on purpose: the demo resets hourly. */
export const DEMO_LOGIN = { name: "Demo Admin", email: "demo@auvyra.org", password: "auvyra-demo" } as const;

export const DEMO_LOCKED_MESSAGE = "This is locked in the demo, so it keeps working for everyone. It works in your own Auvyra.";

/** The demo's real owner, from AUVYRA_DEMO_OWNER_EMAIL, when one is set up. */
export function demoOwnerEmail(): string | null {
  const env = getEnv();
  return env.AUVYRA_DEMO_OWNER_EMAIL && env.AUVYRA_DEMO_OWNER_PASSWORD.length >= 12 ? env.AUVYRA_DEMO_OWNER_EMAIL : null;
}

/** Whether whoever is signed in is the demo's real owner, for whom nothing is locked. */
export async function isDemoOwner(): Promise<boolean> {
  const email = demoOwnerEmail();
  if (!isDemo() || !email) return false;
  // Loaded here, not at the top: the session module reaches the database, which loads this one.
  const { getCurrentUser } = await import("../auth/session");
  const user = await getCurrentUser().catch(() => null);
  return user?.email.toLowerCase() === email && user.role === "owner";
}

/** Returns the refusal while in demo mode, for an action to hand straight back. The demo's real owner is never refused. */
export async function demoLock(): Promise<{ ok: false; message: string } | null> {
  if (!isDemo() || (await isDemoOwner())) return null;
  return { ok: false, message: DEMO_LOCKED_MESSAGE };
}

/** Christmas Day in the UK, when the demo plays its Christmas station, if it has one. */
export function isChristmasDay(now = new Date()): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", month: "numeric", day: "numeric" }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  return part("month") === "12" && part("day") === "25";
}

/** The demo resets on the hour. */
export function nextReset(now = new Date()): Date {
  const next = new Date(now);
  next.setUTCMinutes(0, 0, 0);
  next.setUTCHours(next.getUTCHours() + 1);
  return next;
}

/**
 * What a visitor publishes on the demo stays on the demo: links and images from other sites are
 * dropped, links in text keep their words, and custom CSS is cleared, so the demo can't be used to
 * send people elsewhere or show outside content, for the hour it lasts. Works on any value, deeply.
 */
export function withoutOutsideLinks<T>(value: T, appUrl: string): T {
  const own = new URL(appUrl).origin;
  const outside = (text: string) => /^(https?:)?\/\//i.test(text) && (() => {
    try {
      return new URL(text, own).origin !== own;
    } catch {
      return true;
    }
  })();
  const walk = (item: unknown, key?: string): unknown => {
    if (typeof item === "string") {
      if (key === "customCss") return "";
      if (key && /(href|url|link|website)$/i.test(key) && outside(item)) return "";
      // Rich text: an outside link keeps its words but loses where it goes, and an outside picture goes.
      // Read with an HTML parser, not a pattern. A pattern missed links written without quotes, and
      // could be made to take minutes by a long run of unclosed links, stopping the demo for everyone.
      if (!/<(a|img)\b/i.test(item)) return item;
      const marked = sanitize(item, {
        allowedTags: false,
        allowedAttributes: false,
        allowVulnerableTags: true,
        transformTags: {
          a: (tagName, attribs) => (attribs.href && outside(attribs.href.trim()) ? { tagName: DROPPED, attribs: {} } : { tagName, attribs }),
          img: (tagName, attribs) => (attribs.src && outside(attribs.src.trim()) ? { tagName: DROPPED, attribs: {} } : { tagName, attribs }),
        },
      });
      return marked.replaceAll(`<${DROPPED}>`, "").replaceAll(`</${DROPPED}>`, "").replaceAll(`<${DROPPED} />`, "");
    }
    if (Array.isArray(item)) return item.map((entry) => walk(entry));
    if (item && typeof item === "object" && !(item instanceof Date)) {
      // An Embed block's code runs in a frame on the public page, scripts and all, so on the demo it's
      // always emptied: links and pictures are only part of what it could carry.
      const isEmbed = (item as { type?: unknown }).type === "embed";
      return Object.fromEntries(Object.entries(item).map(([name, entry]) => [name, isEmbed && name === "html" ? "" : walk(entry, name)]));
    }
    return item;
  };
  return walk(value) as T;
}

/** In demo mode, cleans what a visitor saves; otherwise, or for the demo's real owner, hands it back untouched. */
export async function demoSafe<T>(input: T): Promise<T> {
  return isDemo() && !(await isDemoOwner()) ? withoutOutsideLinks(input, getEnv().APP_URL) : input;
}

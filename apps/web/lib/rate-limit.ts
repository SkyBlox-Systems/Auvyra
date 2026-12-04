import { headers } from "next/headers";
import { getEnv } from "./env";

export interface RateLimiter {
  consume(key: string): { allowed: boolean; retryAfterSeconds: number };
  reset(key: string): void;
}

/** Each limiter remembers at most this many visitors. Past it, the ones seen longest ago are forgotten first. */
const MAX_KEYS = 10_000;

/**
 * Fixed-window, in-process limiter. Each instance counts separately, so a
 * multi-replica deployment gets a proportionally higher effective limit.
 */
export function createRateLimiter({ limit, windowMs, now = Date.now }: { limit: number; windowMs: number; now?: () => number }): RateLimiter {
  // A Map keeps the order keys were added, and a key is moved to the end when its window starts again,
  // so the first keys are always the oldest: removing them costs nothing, however many there are.
  const windows = new Map<string, { count: number; resetsAt: number }>();

  return {
    consume(key) {
      const time = now();
      const window = windows.get(key);
      if (!window || window.resetsAt <= time) {
        windows.delete(key);
        while (windows.size >= MAX_KEYS) windows.delete(windows.keys().next().value!);
        windows.set(key, { count: 1, resetsAt: time + windowMs });
        return { allowed: true, retryAfterSeconds: 0 };
      }
      window.count += 1;
      return {
        allowed: window.count <= limit,
        retryAfterSeconds: Math.ceil((window.resetsAt - time) / 1000),
      };
    },
    reset(key) {
      windows.delete(key);
    },
  };
}

/**
 * Slows down guesses at one account without ever locking it. After `after` failures in a window, each
 * attempt waits a little longer, up to `maxDelayMs`, and then still goes ahead. So someone hammering
 * an account makes signing in to it a few seconds slower, never impossible: the right password always
 * works, whatever anyone else has tried.
 */
export function createSlowdown({ after, maxDelayMs, windowMs, now = Date.now }: { after: number; maxDelayMs: number; windowMs: number; now?: () => number }) {
  const counts = new Map<string, { count: number; until: number }>();
  return {
    /** How long this attempt waits before it's checked. */
    delayFor(key: string): number {
      const seen = counts.get(key);
      if (!seen || seen.until <= now()) return 0;
      const over = seen.count - after;
      return over < 0 ? 0 : Math.min(maxDelayMs, 500 * 2 ** over);
    },
    failed(key: string): void {
      const seen = counts.get(key);
      const time = now();
      if (!seen || seen.until <= time) {
        while (counts.size >= MAX_KEYS) counts.delete(counts.keys().next().value!);
        counts.set(key, { count: 1, until: time + windowMs });
      } else seen.count += 1;
    },
    succeeded(key: string): void {
      counts.delete(key);
    },
  };
}

/**
 * Runs at most `max` jobs at once, with up to `waiting` more queued. Password hashing is deliberately
 * slow, so this keeps a flood of sign-ins from taking every CPU. Null when even the queue is full.
 */
export function createGate(max: number, waiting: number) {
  let running = 0;
  const queue: (() => void)[] = [];
  return async function run<T>(job: () => Promise<T>): Promise<T | null> {
    if (running >= max) {
      if (queue.length >= waiting) return null;
      await new Promise<void>((resolve) => queue.push(resolve));
    }
    running += 1;
    try {
      return await job();
    } finally {
      running -= 1;
      queue.shift()?.();
    }
  };
}

// Next gives each server-action file its own copy of this module, so the gate lives on globalThis.
const gates = globalThis as typeof globalThis & { __auvyraHashingGate?: ReturnType<typeof createGate> };

/**
 * Every password check, staff and listener alike, goes through this: four at a time, and 64 waiting.
 * A flood of guesses then queues behind real sign-ins instead of taking the whole server.
 */
export const passwordChecks = () => (gates.__auvyraHashingGate ??= createGate(4, 64));

/** Waits, without holding anything else up. */
export const pause = (ms: number) => (ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

/**
 * The visitor's address from X-Forwarded-For. Each proxy adds the address it saw to the END of the
 * list, and whatever the visitor sent themselves stays at the start. So the address to believe is
 * counted from the end: the last one with a single proxy, the one before it with two (a CDN in front
 * of a web server, say). Reading the first entry would let anyone pick their own "address", and with
 * it a fresh rate limit on every request.
 */
export function addressFrom(forwarded: string | null | undefined, proxies = 1): string {
  const entries = (forwarded ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
  // Fewer entries than proxies means the header did not come the way the settings say. Nothing in it is believed.
  return entries.length >= proxies && proxies >= 1 ? visitorOf(entries[entries.length - proxies]!) : "unknown";
}

/**
 * One visitor per IPv4 address, and per /64 for IPv6: a single home or server is given a whole /64,
 * and could otherwise use a new address for every request.
 */
export function visitorOf(address: string): string {
  const bare = address.replace(/^\[|\]$/g, "").replace(/%.*$/, "").toLowerCase();
  if (!bare.includes(":") || /^::ffff:\d+\.\d+\.\d+\.\d+$/.test(bare)) return bare.replace(/^::ffff:/, "");
  const [head = "", tail = ""] = bare.split("::");
  const left = head ? head.split(":") : [];
  const right = bare.includes("::") ? (tail ? tail.split(":") : []) : [];
  const groups = bare.includes("::") ? [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return `${groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, "") || "0")
    .join(":")}::/64`;
}

/**
 * "direct" and "unknown" stand for everyone at once: every visitor, when no trusted proxy says who
 * they are. A limit on them is a limit on the whole site, so nothing that could lock people out is
 * keyed on them.
 */
export const isSharedAddress = (address: string) => address === "direct" || address === "unknown";

// Once per process, not per request.
const warned = globalThis as typeof globalThis & { __auvyraProxyWarning?: boolean };

/** One shared "direct" address unless a trusted proxy is in front, since without one nothing in the header can be believed. */
export async function clientAddress(): Promise<string> {
  const env = getEnv();
  const forwarded = (await headers()).get("x-forwarded-for");
  if (!env.TRUST_PROXY) {
    if (forwarded && !warned.__auvyraProxyWarning) {
      warned.__auvyraProxyWarning = true;
      console.warn(
        "Requests are arriving through a proxy (they have X-Forwarded-For), but TRUST_PROXY is false, so every visitor counts as one for rate limits. Set TRUST_PROXY=true (and TRUSTED_PROXY_HOPS) in .env.",
      );
    }
    return "direct";
  }
  return addressFrom(forwarded, env.TRUSTED_PROXY_HOPS);
}

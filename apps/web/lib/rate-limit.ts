import { headers } from "next/headers";
import { getEnv } from "./env";

export interface RateLimiter {
  consume(key: string): { allowed: boolean; retryAfterSeconds: number };
  reset(key: string): void;
}

/**
 * Fixed-window, in-process limiter. Each instance counts separately, so a
 * multi-replica deployment gets a proportionally higher effective limit.
 */
export function createRateLimiter({ limit, windowMs, now = Date.now }: { limit: number; windowMs: number; now?: () => number }): RateLimiter {
  const windows = new Map<string, { count: number; resetsAt: number }>();

  return {
    consume(key) {
      const time = now();
      if (windows.size > 10_000) {
        for (const [candidate, window] of windows) {
          if (window.resetsAt <= time) windows.delete(candidate);
        }
      }
      const window = windows.get(key);
      if (!window || window.resetsAt <= time) {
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
 * The visitor's address from X-Forwarded-For. Each proxy adds the address it saw to the END of the
 * list, and whatever the visitor sent themselves stays at the start. So the address to believe is
 * counted from the end: the last one with a single proxy, the one before it with two (a CDN in front
 * of a web server, say). Reading the first entry would let anyone pick their own "address", and with
 * it a fresh rate limit on every request.
 */
export function addressFrom(forwarded: string | null | undefined, proxies = 1): string {
  const entries = (forwarded ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
  // Fewer entries than proxies means the header did not come the way the settings say. Nothing in it is believed.
  return entries.length >= proxies && proxies >= 1 ? entries[entries.length - proxies]! : "unknown";
}

/** One shared "direct" address unless a trusted proxy is in front, since without one nothing in the header can be believed. */
export async function clientAddress(): Promise<string> {
  const env = getEnv();
  if (!env.TRUST_PROXY) return "direct";
  return addressFrom((await headers()).get("x-forwarded-for"), env.TRUSTED_PROXY_HOPS);
}

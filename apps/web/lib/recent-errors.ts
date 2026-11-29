import { redactCredentials } from "@auvyra/config";

/**
 * The last server errors since the station started, kept in memory only, for the Get help page. Only
 * what went wrong and where is kept: no request body, no cookies, and nothing about who was visiting.
 * Messages are scrubbed of addresses, emails and anything that looks like a key before they're kept.
 */
export interface RecentError {
  at: string;
  where: string;
  message: string;
}

const KEEP = 50;
const MESSAGE_LENGTH = 500;

// Next loads this file separately for the startup hook and for pages, so the list lives on globalThis.
const shared = globalThis as typeof globalThis & { __auvyraRecentErrors?: RecentError[] };
const list = (shared.__auvyraRecentErrors ??= []);

/** Takes out what could identify a person or open something: credentials, emails, IP addresses, keys and query strings. */
export function scrub(text: string): string {
  return redactCredentials(text)
    .replace(/[^\s@<>()"']+@[^\s@<>()"']+\.[a-z]{2,}/gi, "[email]")
    .replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/gi, "$1")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[address]")
    .replace(/\b(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}\b/gi, "[address]")
    .replace(/\b[0-9a-f]{32,}\b/gi, "[key]")
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, "[key]")
    .replace(/\b(Bearer|Basic)\s+\S+/gi, "$1 [key]")
    .slice(0, MESSAGE_LENGTH);
}

/** Keeps one error. Paths lose their query string, which can carry tokens. */
export function noteError(error: unknown, where: string, now = new Date()): void {
  const { name, message, digest } = (error ?? {}) as { name?: unknown; message?: unknown; digest?: unknown };
  const text = [typeof name === "string" ? name : "Error", typeof message === "string" ? message : String(error)].join(": ");
  list.push({
    at: now.toISOString(),
    where: scrub(where.split("?")[0] ?? where).slice(0, 200),
    message: scrub(`${text}${typeof digest === "string" ? ` (digest ${digest})` : ""}`),
  });
  if (list.length > KEEP) list.splice(0, list.length - KEEP);
}

/** Newest first. */
export const recentErrors = (): RecentError[] => list.toReversed();

/** For tests. */
export const clearRecentErrors = () => {
  list.length = 0;
};

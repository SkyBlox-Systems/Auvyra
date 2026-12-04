import { createRateLimiter, type RateLimiter } from "./rate-limit";

/**
 * Password and code checks made from inside a session: changing the password, and turning two-factor
 * sign-in on or off or replacing its recovery codes. Someone at a borrowed browser could otherwise
 * guess at the password, or at the six-digit code, without end. Six tries every ten minutes for each
 * person, across all of these together, and a success starts the count again.
 */
const shared = globalThis as typeof globalThis & { __auvyraSessionChecks?: RateLimiter };
const limiter = () => (shared.__auvyraSessionChecks ??= createRateLimiter({ limit: 6, windowMs: 10 * 60 * 1000 }));

export const TOO_MANY_CHECKS = { ok: false as const, message: "Too many tries. Wait ten minutes, then try again." };

/** Counts one try for this person, and says whether it may go ahead. */
export const mayCheck = (userId: string) => limiter().consume(userId).allowed;

/** After a success, the count starts again. */
export const checkSucceeded = (userId: string) => limiter().reset(userId);

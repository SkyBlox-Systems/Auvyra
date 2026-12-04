import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
const { addressFrom, createGate, createRateLimiter, createSlowdown, isSharedAddress, visitorOf } = await import("./rate-limit");

describe("who a visitor is", () => {
  it("counts a whole IPv6 /64 as one visitor, and an IPv4 address as itself", () => {
    expect(visitorOf("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe("2001:db8:1:2::/64");
    expect(visitorOf("2001:db8:1:2::9")).toBe("2001:db8:1:2::/64");
    expect(visitorOf("2001:DB8::1")).toBe("2001:db8:0:0::/64");
    expect(visitorOf("[2001:db8:1:2::1]")).toBe("2001:db8:1:2::/64");
    expect(visitorOf("203.0.113.9")).toBe("203.0.113.9");
    expect(visitorOf("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(addressFrom("1.1.1.1, 2001:db8:5:6::77")).toBe("2001:db8:5:6::/64");
  });

  it("never treats everyone-at-once as one visitor", () => {
    expect(isSharedAddress("direct")).toBe(true);
    expect(isSharedAddress("unknown")).toBe(true);
    expect(isSharedAddress("203.0.113.9")).toBe(false);
  });
});

describe("limits", () => {
  it("forgets the oldest visitors first once it's full, without slowing down", () => {
    let time = 0;
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, now: () => time });
    expect(limiter.consume("first").allowed).toBe(true);
    expect(limiter.consume("first").allowed).toBe(false);
    for (let index = 0; index < 10_000; index += 1) limiter.consume(`visitor-${index}`);
    // "first" was the oldest, so it was forgotten to make room.
    expect(limiter.consume("first").allowed).toBe(true);
    time += 1;
    const started = performance.now();
    for (let index = 0; index < 20_000; index += 1) limiter.consume(`more-${index}`);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("slows down guesses at an account but never refuses them", () => {
    let time = 0;
    const slowdown = createSlowdown({ after: 5, maxDelayMs: 8000, windowMs: 60_000, now: () => time });
    for (let index = 0; index < 5; index += 1) slowdown.failed("owner@example.com");
    expect(slowdown.delayFor("owner@example.com")).toBe(500);
    for (let index = 0; index < 20; index += 1) slowdown.failed("owner@example.com");
    expect(slowdown.delayFor("owner@example.com")).toBe(8000);
    expect(slowdown.delayFor("someone-else@example.com")).toBe(0);
    time += 60_001;
    expect(slowdown.delayFor("owner@example.com")).toBe(0);
    slowdown.failed("owner@example.com");
    slowdown.succeeded("owner@example.com");
    expect(slowdown.delayFor("owner@example.com")).toBe(0);
  });

  it("runs only so many password checks at once, and turns the rest away once the queue is full", async () => {
    const gate = createGate(2, 1);
    let running = 0;
    let most = 0;
    const releases: (() => void)[] = [];
    const job = () =>
      gate(async () => {
        running += 1;
        most = Math.max(most, running);
        await new Promise<void>((resolve) => releases.push(resolve));
        running -= 1;
        return "done";
      });
    const first = job();
    const second = job();
    const queued = job();
    expect(await job()).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0));
    releases.shift()!();
    expect(await first).toBe("done");
    await new Promise((resolve) => setTimeout(resolve, 0));
    while (releases.length) releases.shift()!();
    await new Promise((resolve) => setTimeout(resolve, 0));
    while (releases.length) releases.shift()!();
    expect(await Promise.all([second, queued])).toEqual(["done", "done"]);
    expect(most).toBe(2);
  });
});

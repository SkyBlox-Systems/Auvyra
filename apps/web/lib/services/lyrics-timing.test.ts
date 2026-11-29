import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../azuracast", () => ({ connectStation: async () => null }));
const { measureLead, nextTitleChange } = await import("./lyrics-timing");

const METAINT = 1024;

/** A stream with titles inside it, as Icecast sends: a block of sound, then a title block, again and again. */
function metadataBlock(title: string): Buffer {
  const text = Buffer.from(`StreamTitle='${title}';`);
  const length = Math.ceil(text.length / 16);
  const block = Buffer.alloc(1 + length * 16);
  block[0] = length;
  text.copy(block, 1);
  return block;
}

let server: Server | null = null;
afterEach(() => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())));

/** Sends "First Song" for a while, then "Next Song". */
async function stream(changeAfterMs: number, withTitles = true): Promise<string> {
  server = createServer((_request, response) => {
    response.writeHead(200, withTitles ? { "icy-metaint": String(METAINT), "Content-Type": "audio/mpeg" } : { "Content-Type": "audio/mpeg" });
    const started = Date.now();
    const timer = setInterval(() => {
      response.write(Buffer.alloc(METAINT));
      if (withTitles) response.write(metadataBlock(Date.now() - started < changeAfterMs ? "First Song" : "Next Song"));
    }, 20);
    response.on("close", () => clearInterval(timer));
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}/radio.mp3`;
}

describe("measuring lyrics timing", () => {
  it("notes when the next song's title arrives in the stream", async () => {
    const url = await stream(300);
    const before = Date.now();
    const change = await nextTitleChange(url, 5000);
    expect(change.title).toBe("Next Song");
    expect(change.at - before).toBeGreaterThanOrEqual(250);
  });

  it("compares that with when AzuraCast says the song started", async () => {
    const url = await stream(200);
    let reported = 1_000;
    // AzuraCast reports the new song as starting four seconds after it arrived in the stream.
    const startedAt = async () => reported;
    const measuring = measureLead(url, startedAt, 5000);
    await new Promise((resolve) => setTimeout(resolve, 600));
    reported = Date.now() + 4000;
    const lead = await measuring;
    expect(lead).toBeGreaterThan(3.3);
    expect(lead).toBeLessThan(4.7);
  });

  it("says why when the stream carries no titles, or no song starts in time", async () => {
    await expect(nextTitleChange(await stream(100, false), 2000)).rejects.toThrow("doesn't send song titles");
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = null;
    await expect(nextTitleChange(await stream(60_000), 500)).rejects.toThrow("No new song started");
  });
});

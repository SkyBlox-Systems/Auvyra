import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../db", () => ({ getDb: async () => null }));
const { fromWordPressExport } = await import("./wordpress");
const { plainText, MOST_TEXT } = await import("./types");
const { fromCsv } = await import("./csv");
const { unserializePhp } = await import("./php");

/** How long something takes, in milliseconds. */
const timed = (work: () => unknown) => {
  const started = performance.now();
  work();
  return performance.now() - started;
};

/**
 * Files and pages from someone else's site are read on the station's one server process, so anything
 * slow stops the website and the player for everybody. Each of these took from 17 seconds to an hour
 * before the readers were written as single passes.
 */
describe("hostile files and pages can't tie up the station", () => {
  const wrap = (inside: string) => `<rss xmlns:wp="http://wordpress.org/export/1.2/"><channel>${inside}</channel></rss><!-- wordpress.org/export -->`;

  it.each([
    ["items never closed", "<item>".repeat(1_500_000)],
    ["settings never closed", `<item><title>x</title><wp:status>publish</wp:status><wp:post_type>post</wp:post_type>${"<wp:postmeta>".repeat(700_000)}</item>`],
    ["unfinished CDATA", `<item><title>${"<![CDATA[".repeat(900_000)}</title></item>`],
  ])("an export file with %s", (_name, inside) => {
    expect(timed(() => fromWordPressExport(wrap(inside), "x.xml"))).toBeLessThan(3000);
  });

  it.each([
    ["scripts never closed", "<script ".repeat(120_000)],
    ["tags never closed", "<".repeat(900_000)],
    ["entities", "&#".repeat(400_000)],
  ])("text with %s", (_name, text) => {
    expect(timed(() => plainText(text))).toBeLessThan(3000);
  });

  it("reads no more than a set amount of any one field", () => {
    expect(plainText("a".repeat(MOST_TEXT + 500)).length).toBe(MOST_TEXT);
  });

  it("still reads ordinary text the same way", () => {
    expect(plainText("<p>One<br>two</p><script>bad()</script><style>p{}</style><h2>Three</h2> &amp; four")).toBe("One\ntwo\nThree\n& four");
    expect(plainText("before <script>never closed")).toBe("before");
  });

  it("a spreadsheet of quotes, and deeply nested settings", () => {
    expect(timed(() => fromCsv(`Name,Bio\n${'"'.repeat(2_000_000)}`, "presenters", "x.csv"))).toBeLessThan(3000);
    expect(timed(() => unserializePhp("a:1:{i:0;".repeat(200_000)))).toBeLessThan(3000);
    expect(unserializePhp("a:1:{i:0;".repeat(50))).toBeNull();
  });
});

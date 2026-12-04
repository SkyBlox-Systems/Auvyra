import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { parseChangelog } = await import("./changelog");
const { ChangelogText } = await import("../components/dashboard/changelog-text");

describe("the patch notes", () => {
  it("reads the real changelog into versions, newest first, with their sections", () => {
    const versions = parseChangelog(readFileSync(fileURLToPath(new URL("../../../CHANGELOG.md", import.meta.url)), "utf8"));
    expect(versions[0]?.version).toBe("1.2.0");
    expect(versions.map((entry) => entry.version)).toContain("1.0.0");
    const first = versions.find((entry) => entry.version === "1.0.0")!;
    expect(first.intro).toEqual(["The first public version."]);
    expect(first.sections.map((section) => section.title)).toContain("The dashboard");
    expect(first.sections.every((section) => section.items.length > 0)).toBe(true);
  });

  it("joins a wrapped line to its bullet, and ignores anything before the first version", () => {
    const versions = parseChangelog("# Changelog\n\nIntro text.\n\n## 2.0.0\n\n### Fixed\n\n- One thing\n  that wraps.\n- Another\n\n## 1.9.0\n\n- No heading\n");
    expect(versions).toEqual([
      { version: "2.0.0", intro: [], sections: [{ title: "Fixed", items: ["One thing that wraps.", "Another"] }] },
      { version: "1.9.0", intro: [], sections: [{ title: "", items: ["No heading"] }] },
    ]);
  });

  it("shows bold, code and links to Auvyra's own docs, and nothing that could run", () => {
    const html = (text: string) => renderToStaticMarkup(ChangelogText({ text }));
    expect(html("Open **Updates** and run `docker compose up -d`.")).toBe('Open <strong class="font-medium text-foreground">Updates</strong> and run <code class="rounded bg-elevated px-1 py-0.5 font-mono text-xs">docker compose up -d</code>.');
    expect(html("See [Updates](https://docs.auvyra.org/dashboard/updates).")).toContain('href="https://docs.auvyra.org/dashboard/updates"');
    expect(html("See [the docs](/docs/installation/https).")).toContain('href="https://docs.auvyra.org/installation/https"');
    // Anywhere else, and anything that isn't a web address, is shown as plain words.
    expect(html("[click](javascript:alert(1))")).not.toContain("href");
    expect(html("[click](https://evil.example/x)")).toBe("click");
    expect(html("<img src=x onerror=alert(1)>")).toBe("&lt;img src=x onerror=alert(1)&gt;");
  });
});

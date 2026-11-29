import { describe, expect, it } from "vitest";
import { duplicateSection, insertSection, moveInList, moveSection, neighbourIndex, newSection, stepSection } from "./builder-ops";
import { DEFAULT_BLOCK_STYLE, type Block, type HomepageSection } from "./site-config";

const text: Extract<Block, { type: "text" }> = { type: "text", style: DEFAULT_BLOCK_STYLE, heading: "", body: "" };
const section = (id: string, column: HomepageSection["column"], extra: Partial<HomepageSection> = {}): HomepageSection => ({ id, enabled: true, column, title: "", hideOn: "none", showFrom: "", showUntil: "", ...extra });
const ids = (list: HomepageSection[]) => list.map((item) => item.id);

describe("builder operations", () => {
  const list = [section("a", "main"), section("b", "main"), section("c", "sidebar")];

  it("inserts before a section, or at the end of its column", () => {
    const added = section("new", undefined, { block: text });
    expect(ids(insertSection(list, added, "main", "b"))).toEqual(["a", "new", "b", "c"]);
    expect(ids(insertSection(list, added, "main", null))).toEqual(["a", "b", "new", "c"]);
    expect(insertSection(list, added, "top", null).at(-1)).toMatchObject({ id: "new", column: "top" });
  });

  it("moves between columns, and ignores dropping a section on itself", () => {
    const moved = moveSection(list, "a", "sidebar", "c");
    expect(ids(moved)).toEqual(["b", "a", "c"]);
    expect(moved[1]).toMatchObject({ column: "sidebar" });
    expect(moveSection(list, "a", "main", "a")).toBe(list);
  });

  it("steps within a column, past hidden sections, and stops at the ends", () => {
    const withHidden = [section("a", "main"), section("hidden", "main", { enabled: false }), section("b", "main")];
    expect(ids(stepSection(withHidden, "b", -1))).toEqual(["b", "hidden", "a"]);
    expect(ids(stepSection(list, "a", -1))).toEqual(["a", "b", "c"]);
    expect(ids(stepSection(list, "b", 1))).toEqual(["a", "b", "c"]);
  });

  it("copies blocks, but not built-in sections", () => {
    const withBlock = [section("x", "main", { block: text })];
    expect(ids(duplicateSection(withBlock, "x", "y"))).toEqual(["x", "y"]);
    expect(ids(duplicateSection(list, "a", "y"))).toEqual(["a", "b", "c"]);
  });

  it("makes new sections that pass the same shape as saved ones", () => {
    expect(newSection("x", text)).toEqual({ id: "x", enabled: true, title: "", hideOn: "none", showFrom: "", showUntil: "", block: text });
  });

  it("steps past blocks on the other side of a page's content", () => {
    const above = { ...text, style: { ...DEFAULT_BLOCK_STYLE, placement: "above" as const } };
    const blocks: Block[] = [above, text, above];
    expect(neighbourIndex(blocks, 0, 1)).toBe(2);
    expect(neighbourIndex(blocks, 2, -1)).toBe(0);
    expect(neighbourIndex(blocks, 1, 1)).toBe(1);
  });

  it("reorders page blocks and stays in range", () => {
    const blocks: Block[] = [{ ...text, heading: "1" }, { ...text, heading: "2" }];
    expect(moveInList(blocks, 1, 0).map((block) => (block.type === "text" ? block.heading : ""))).toEqual(["2", "1"]);
    expect(moveInList(blocks, 0, -1)).toBe(blocks);
  });
});

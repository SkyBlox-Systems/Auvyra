import { sectionColumn, type Block, type HomepageSection, type SectionColumn } from "./site-config";

/** Not crypto.randomUUID: browsers only offer it on secure pages. */
export const newSectionId = () => `block-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function placeInColumn(list: HomepageSection[], section: HomepageSection, column: SectionColumn, beforeId: string | null): HomepageSection[] {
  const placed = { ...section, column };
  const next = list.filter((item) => item.id !== section.id);
  const before = beforeId ? next.findIndex((item) => item.id === beforeId) : -1;
  if (before >= 0) {
    next.splice(before, 0, placed);
    return next;
  }
  const last = next.findLastIndex((item) => sectionColumn(item) === column);
  next.splice(last === -1 ? next.length : last + 1, 0, placed);
  return next;
}

export const insertSection = placeInColumn;

export function moveSection(list: HomepageSection[], id: string, column: SectionColumn, beforeId: string | null): HomepageSection[] {
  const section = list.find((item) => item.id === id);
  return section && beforeId !== id ? placeInColumn(list, section, column, beforeId) : list;
}

/** One place up or down among what is visible in the same column. */
export function stepSection(list: HomepageSection[], id: string, offset: -1 | 1): HomepageSection[] {
  const section = list.find((item) => item.id === id);
  if (!section) return list;
  const column = sectionColumn(section);
  const neighbours = list.filter((item) => sectionColumn(item) === column && (item.enabled || item.id === id));
  const swapWith = neighbours[neighbours.findIndex((item) => item.id === id) + offset];
  if (!swapWith) return list;
  return list.map((item) => (item.id === id ? swapWith : item.id === swapWith.id ? section : item));
}

export const newSection = (id: string, block: Block): HomepageSection => ({ id, enabled: true, title: "", hideOn: "none", showFrom: "", showUntil: "", block });

/** The next place up or down on the same side of a page's own content. */
export function neighbourIndex(blocks: Block[], index: number, offset: -1 | 1): number {
  const placement = blocks[index]?.style.placement;
  let target = index + offset;
  while (blocks[target] && blocks[target]?.style.placement !== placement) target += offset;
  return blocks[target] ? target : index;
}

export function duplicateSection(list: HomepageSection[], id: string, newId: string): HomepageSection[] {
  const index = list.findIndex((item) => item.id === id);
  const section = list[index];
  if (!section?.block) return list;
  const next = [...list];
  next.splice(index + 1, 0, { ...section, id: newId });
  return next;
}

export function moveInList(blocks: Block[], from: number, to: number): Block[] {
  if (to < 0 || to >= blocks.length) return blocks;
  const next = [...blocks];
  const [block] = next.splice(from, 1);
  next.splice(to, 0, block!);
  return next;
}

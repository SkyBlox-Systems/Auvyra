import "server-only";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * The patch notes: CHANGELOG.md from the repository, which ships with each version (the Docker image
 * copies it in). Read once per process, because it only changes when Auvyra does.
 */

export interface ChangelogSection {
  title: string;
  items: string[];
}

export interface ChangelogVersion {
  version: string;
  /** Lines before the first ### heading, such as "The first public version." */
  intro: string[];
  sections: ChangelogSection[];
}

/** Turns the changelog's Markdown into versions, newest first. Only what the changelog uses is understood. */
export function parseChangelog(text: string): ChangelogVersion[] {
  const versions: ChangelogVersion[] = [];
  let version: ChangelogVersion | null = null;
  let section: ChangelogSection | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const heading = /^## +(\d+\.\d+\.\d+)\b/.exec(line);
    if (heading) {
      version = { version: heading[1]!, intro: [], sections: [] };
      versions.push(version);
      section = null;
      continue;
    }
    if (!version) continue;
    if (/^## /.test(line)) {
      version = null;
      continue;
    }
    const subheading = /^### +(.+)$/.exec(line);
    if (subheading) {
      section = { title: subheading[1]!.trim(), items: [] };
      version.sections.push(section);
      continue;
    }
    const item = /^[-*] +(.+)$/.exec(line);
    if (item) {
      if (!section) {
        section = { title: "", items: [] };
        version.sections.push(section);
      }
      section.items.push(item[1]!.trim());
      continue;
    }
    // A wrapped bullet carries on the one before it.
    if (/^ {2,}\S/.test(raw) && section?.items.length) {
      section.items[section.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    if (line.trim() && !section) version.intro.push(line.trim());
  }
  return versions;
}

const shared = globalThis as typeof globalThis & { __auvyraChangelog?: ChangelogVersion[] };

/** Looks in the folder Auvyra runs from and the ones above it, so it's found in Docker and in development. */
function findChangelog(): string | null {
  let folder = process.cwd();
  for (let depth = 0; depth < 4; depth += 1) {
    const file = path.join(/*turbopackIgnore: true*/ folder, "CHANGELOG.md");
    if (existsSync(file)) return file;
    folder = path.dirname(folder);
  }
  return null;
}

export function loadChangelog(): ChangelogVersion[] {
  if (shared.__auvyraChangelog) return shared.__auvyraChangelog;
  const file = findChangelog();
  const versions = file ? parseChangelog(readFileSync(file, "utf8")) : [];
  shared.__auvyraChangelog = versions;
  return versions;
}

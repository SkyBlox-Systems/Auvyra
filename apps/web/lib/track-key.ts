import { createHash } from "node:crypto";

/** The same song keeps its identity across plays, however AzuraCast identifies it. */
export function trackKey(artist: string, title: string): string {
  return createHash("sha256").update(`${artist}\u0000${title}`.toLowerCase()).digest("hex").slice(0, 40);
}

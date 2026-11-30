import type { DatabaseAdapter, User } from "@auvyra/database";
import { z } from "zod";
import { compareVersions, currentVersion } from "./updates";

/**
 * Which version's patch notes each person has seen, so the dashboard can say once that Auvyra was
 * updated. Someone who has never been told anything is simply marked as up to date: a new team member
 * doesn't need to hear about an update from before they joined.
 */

const SEEN_KEY = "whatsNew.seen";
const scope = (user: Pick<User, "id">) => `user:${user.id}`;

/** The version to tell this person about, or null when there's nothing new for them. */
export async function unseenUpdate(db: DatabaseAdapter, user: Pick<User, "id">): Promise<string | null> {
  const saved = z.string().safeParse((await db.settings.get(scope(user), SEEN_KEY))?.value);
  if (!saved.success) {
    await db.settings.set(scope(user), SEEN_KEY, currentVersion);
    return null;
  }
  return compareVersions(currentVersion, saved.data) > 0 ? currentVersion : null;
}

/** Marks this version's notes as seen. */
export async function markWhatsNewSeen(db: DatabaseAdapter, user: Pick<User, "id">): Promise<void> {
  await db.settings.set(scope(user), SEEN_KEY, currentVersion);
}

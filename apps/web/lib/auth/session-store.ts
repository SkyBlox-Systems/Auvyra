import { createHash, randomBytes } from "node:crypto";
import type { Repositories, User } from "@auvyra/database";
import { SESSION_ABSOLUTE_MS, SESSION_IDLE_MS, SESSION_RENEW_AFTER_MS } from "./constants";
import { burnPasswordCheck, verifyPassword } from "./password";

type AuthRepositories = Pick<Repositories, "users" | "sessions">;

/** The cookie holds the token; the database only ever holds its SHA-256 digest. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function issueSession(db: AuthRepositories, userId: string, userAgent: string | null, now = new Date()) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_IDLE_MS);
  // Not every engine expires rows on its own, so each sign-in clears out old ones.
  await db.sessions.deleteExpired(now);
  await db.sessions.create({
    tokenHash: hashToken(token),
    userId,
    userAgent: userAgent?.slice(0, 512) ?? null,
    expiresAt,
  });
  return { token, expiresAt };
}

/** Resolves a token to its active user, sliding the idle expiry forward. */
export async function validateSession(db: AuthRepositories, token: string, now = new Date()): Promise<User | null> {
  const session = await db.sessions.findByTokenHash(hashToken(token));
  if (!session) return null;

  const pastAbsoluteLimit = now.getTime() - session.createdAt.getTime() >= SESSION_ABSOLUTE_MS;
  if (session.expiresAt <= now || pastAbsoluteLimit) {
    await db.sessions.delete(session.id);
    return null;
  }

  const user = await db.users.findById(session.userId);
  if (!user || user.status !== "active") {
    await db.sessions.delete(session.id);
    return null;
  }

  if (now.getTime() - session.lastSeenAt.getTime() >= SESSION_RENEW_AFTER_MS) {
    const idleLimit = now.getTime() + SESSION_IDLE_MS;
    const absoluteLimit = session.createdAt.getTime() + SESSION_ABSOLUTE_MS;
    await db.sessions.touch(session.id, now, new Date(Math.min(idleLimit, absoluteLimit)));
  }
  return user;
}

export async function authenticate(db: AuthRepositories, email: string, password: string): Promise<User | null> {
  const user = await db.users.findByEmail(email).catch(() => null);
  if (!user) {
    await burnPasswordCheck(password);
    return null;
  }
  const matches = await verifyPassword(user.passwordHash, password);
  return matches && user.status === "active" ? user : null;
}

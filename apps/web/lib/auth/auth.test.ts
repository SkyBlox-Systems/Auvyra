import { randomUUID } from "node:crypto";
import { createDatabase, type DatabaseAdapter } from "@auvyra/database";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SESSION_ABSOLUTE_MS, SESSION_IDLE_MS, SESSION_RENEW_AFTER_MS } from "./constants";
import { hashPassword, passwordSchema, verifyPassword } from "./password";
import { can, ROLE_PERMISSIONS, safeNextPath } from "./permissions";
import { authenticate, hashToken, issueSession, validateSession } from "./session-store";

let server: MongoMemoryServer;
let db: DatabaseAdapter;
let passwordHash: string;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  db = await createDatabase({ provider: "mongodb", url: server.getUri("auvyra-auth") });
  await db.connect();
  await db.initialize();
  passwordHash = await hashPassword("correct horse battery");
});

afterAll(async () => {
  await db.disconnect();
  await server.stop();
});

let email: string;
beforeEach(() => {
  email = `${randomUUID()}@example.com`;
});

const createUser = (status: "active" | "disabled" = "active") =>
  db.users.create({ email, name: "Test", passwordHash, status });

describe("passwords", () => {
  it("hashes with Argon2id and verifies", async () => {
    expect(passwordHash.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(passwordHash, "correct horse battery")).toBe(true);
    expect(await verifyPassword(passwordHash, "wrong")).toBe(false);
    expect(await verifyPassword("not-a-hash", "anything")).toBe(false);
  });

  it("enforces length limits", () => {
    expect(passwordSchema.safeParse("short").success).toBe(false);
    expect(passwordSchema.safeParse("x".repeat(129)).success).toBe(false);
    expect(passwordSchema.safeParse("a sufficiently long one").success).toBe(true);
  });
});

describe("authenticate", () => {
  it("accepts the right password, case-insensitive on email", async () => {
    const user = await createUser();
    expect((await authenticate(db, email.toUpperCase(), "correct horse battery"))?.id).toBe(user.id);
  });

  it("rejects a wrong password, unknown user and disabled user", async () => {
    await createUser();
    expect(await authenticate(db, email, "wrong password!")).toBeNull();
    expect(await authenticate(db, "nobody@example.com", "correct horse battery")).toBeNull();
    email = `${randomUUID()}@example.com`;
    await createUser("disabled");
    expect(await authenticate(db, email, "correct horse battery")).toBeNull();
  });

  it("handles a malformed email without throwing", async () => {
    expect(await authenticate(db, "not-an-email", "anything")).toBeNull();
  });
});

describe("sessions", () => {
  it("stores only a digest of the token", async () => {
    const user = await createUser();
    const { token } = await issueSession(db, user.id, "test-agent");
    expect(await db.sessions.findByTokenHash(hashToken(token))).not.toBeNull();
    await expect(db.sessions.findByTokenHash(token)).rejects.toThrow();
  });

  it("resolves a valid token and rejects an unknown one", async () => {
    const user = await createUser();
    const { token } = await issueSession(db, user.id, null);
    expect((await validateSession(db, token))?.id).toBe(user.id);
    expect(await validateSession(db, "forged-token")).toBeNull();
  });

  it("expires after the idle window", async () => {
    const user = await createUser();
    const issued = new Date();
    const { token } = await issueSession(db, user.id, null, issued);
    const later = new Date(issued.getTime() + SESSION_IDLE_MS + 1000);
    expect(await validateSession(db, token, later)).toBeNull();
    expect(await db.sessions.findByTokenHash(hashToken(token))).toBeNull();
  });

  it("slides the idle window but never past the absolute limit", async () => {
    const user = await createUser();
    const { token } = await issueSession(db, user.id, null);
    const session = (await db.sessions.findByTokenHash(hashToken(token)))!;

    const nextHour = new Date(session.createdAt.getTime() + SESSION_RENEW_AFTER_MS + 1000);
    await validateSession(db, token, nextHour);
    const renewed = (await db.sessions.findByTokenHash(hashToken(token)))!;
    expect(renewed.expiresAt.getTime()).toBe(nextHour.getTime() + SESSION_IDLE_MS);

    await db.sessions.touch(session.id, nextHour, new Date(session.createdAt.getTime() + 2 * SESSION_ABSOLUTE_MS));
    const beyond = new Date(session.createdAt.getTime() + SESSION_ABSOLUTE_MS + 1000);
    expect(await validateSession(db, token, beyond)).toBeNull();
  });

  it("revokes sessions when an account is disabled or logged out everywhere", async () => {
    const user = await createUser();
    const first = await issueSession(db, user.id, null);
    await db.users.update(user.id, { status: "disabled" });
    expect(await validateSession(db, first.token)).toBeNull();

    await db.users.update(user.id, { status: "active" });
    const second = await issueSession(db, user.id, null);
    await db.sessions.deleteByUser(user.id);
    expect(await validateSession(db, second.token)).toBeNull();
  });

  it("reflects a role change on the next request", async () => {
    const user = await createUser();
    const { token } = await issueSession(db, user.id, null);
    await db.users.update(user.id, { role: "editor" });
    expect((await validateSession(db, token))?.role).toBe("editor");
  });
});

describe("permissions", () => {
  it("reserves system settings for the owner", () => {
    expect(can("owner", "system.manage")).toBe(true);
    expect(can("administrator", "system.manage")).toBe(false);
  });

  it("restricts contact messages to owners and administrators", () => {
    expect(can("administrator", "contact.review")).toBe(true);
    expect(can("editor", "contact.review")).toBe(false);
  });

  it("restricts integrations to owners and administrators", () => {
    const allowed = Object.keys(ROLE_PERMISSIONS).filter((role) => can(role as "owner", "integrations.manage"));
    expect(allowed).toEqual(["owner", "administrator"]);
  });

  it("lets viewers look, and change nothing", () => {
    expect(ROLE_PERMISSIONS.viewer).toEqual(["dashboard.view", "station.view"]);
  });
});

describe("safeNextPath", () => {
  it.each(["https://evil.example", "//evil.example", "/dashboard/../../evil", "/login", "/dashboard?x=//evil", "\\\\evil", null])(
    "rejects %s",
    (value) => {
      expect(safeNextPath(value)).toBe("/dashboard");
    },
  );

  it("keeps a dashboard path", () => {
    expect(safeNextPath("/dashboard/integrations")).toBe("/dashboard/integrations");
  });
});

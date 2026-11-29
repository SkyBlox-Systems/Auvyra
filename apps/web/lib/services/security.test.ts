import { createHash, randomUUID } from "node:crypto";
import { createDatabase, type DatabaseAdapter, type Station, type User, type UserRole } from "@auvyra/database";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword, verifyPassword } from "../auth/password";
import { recoverOwnerAccount } from "./recovery";
import { timeStep, totpAt } from "../auth/totp";
import { describeDevice } from "./account-alerts";
import { pauseEmailQueue, saveEmailSettings } from "./email";
import { listOwnSessions, recordFailedCode, recordFailedSignIn, recordSignIn, securityChecks, signOutOtherOwnSessions, signOutOwnSession } from "./security";
import {
  beginTwoFactorSetup,
  confirmTwoFactorSetup,
  disableTwoFactor,
  hasTwoFactor,
  loadSecurityPolicy,
  mustSetUpTwoFactor,
  replaceRecoveryCodes,
  saveSecurityPolicy,
  twoFactorStatus,
  verifySecondFactor,
  type TwoFactorSetup,
} from "./two-factor";
import { resetUserTwoFactor } from "./users";

let server: MongoMemoryServer;
let db: DatabaseAdapter;
let station: Station;
const PASSWORD = "a-long-test-password";
const WINDOWS_EDGE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36 Edg/150.0.0.0";
const IPHONE_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1";

const makeUser = async (role: UserRole = "owner"): Promise<User> => db.users.create({ email: `${randomUUID()}@example.com`, name: `${role} person`, passwordHash: await hashPassword(PASSWORD), role });
const mailsTo = async (email: string) => (await db.records.list({ stationId: station.id, kind: "email" }, { perPage: 100 })).items.filter((item) => item.data.to === email).map((item) => String(item.data.subject));

/** Turns two-factor on, as someone would with their phone, and hands back what the phone knows. */
async function enable(user: User, now = Date.now()) {
  const setup = (await beginTwoFactorSetup(db, user, "Test FM")) as TwoFactorSetup;
  const secret = setup.secret.replaceAll(" ", "");
  const result = await confirmTwoFactorSetup(db, user, { code: totpAt(secret, timeStep(now)), password: PASSWORD }, now);
  return { secret, recoveryCodes: result.recoveryCodes!, result };
}

beforeAll(async () => {
  vi.stubEnv("DATABASE_PROVIDER", "mongodb");
  vi.stubEnv("DATABASE_URL", "mongodb://127.0.0.1:27017/unused");
  vi.stubEnv("ENCRYPTION_KEY", "56".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
  vi.stubEnv("APP_URL", "https://radio.example.com");
  pauseEmailQueue(true);
  server = await MongoMemoryServer.create();
  db = await createDatabase({ provider: "mongodb", url: server.getUri("auvyra-security") });
  await db.connect();
  await db.initialize();
  station = await db.stations.create({ name: "Test FM", slug: "test-fm" });
  const owner = await makeUser();
  await saveEmailSettings({ db, station, user: owner }, { host: "mail.example.com", port: 587, security: "starttls", username: "u", password: "p", fromName: "Test FM", fromEmail: "radio@example.com", perMinute: 60 });
});

afterAll(async () => {
  vi.unstubAllEnvs();
  pauseEmailQueue(false);
  await db.disconnect();
  await server.stop();
});

beforeEach(async () => {
  await db.settings.set("system", "security.policy", { requireTwoFactor: false });
});

describe("two-factor sign-in", () => {
  it("is set up with a code from the app, and keeps the key encrypted", async () => {
    const user = await makeUser();
    const setup = (await beginTwoFactorSetup(db, user, "Test FM")) as TwoFactorSetup;
    expect(setup.uri).toMatch(/^otpauth:\/\/totp\/Test%20FM%3A/);
    expect(await hasTwoFactor(db, user.id)).toBe(false);
    expect(await confirmTwoFactorSetup(db, user, { code: totpAt(setup.secret.replaceAll(" ", ""), timeStep(Date.now())), password: "wrong-password" })).toMatchObject({ ok: false, fields: { password: expect.any(String) } });
    expect(await confirmTwoFactorSetup(db, user, { code: "000000", password: PASSWORD })).toMatchObject({ ok: false, fields: { code: expect.any(String) } });

    const secret = setup.secret.replaceAll(" ", "");
    const result = await confirmTwoFactorSetup(db, user, { code: totpAt(secret, timeStep(Date.now())), password: PASSWORD });
    expect(result).toMatchObject({ ok: true });
    expect(result.recoveryCodes).toHaveLength(10);
    expect(await twoFactorStatus(db, user.id)).toMatchObject({ enabled: true, recoveryLeft: 10 });

    const stored = JSON.stringify(await db.settings.list(`user:${user.id}`));
    expect(stored).not.toContain(secret);
    for (const code of result.recoveryCodes!) expect(stored).not.toContain(code);
    expect(await mailsTo(user.email)).toContain("Test FM: Two-factor sign-in is on");
  });

  it("gives up on a setup left for over 15 minutes", async () => {
    const user = await makeUser();
    const setup = (await beginTwoFactorSetup(db, user, "Test FM")) as TwoFactorSetup;
    const later = Date.now() + 16 * 60 * 1000;
    expect(await confirmTwoFactorSetup(db, user, { code: totpAt(setup.secret.replaceAll(" ", ""), timeStep(later)), password: PASSWORD }, later)).toMatchObject({ ok: false, message: expect.stringContaining("Start again") });
  });

  it("takes each app code and each recovery code only once", async () => {
    const user = await makeUser();
    const now = Date.now();
    const { secret, recoveryCodes } = await enable(user, now - 60_000);
    const code = totpAt(secret, timeStep(now));
    expect(await verifySecondFactor(db, user.id, code, now)).toBe("code");
    expect(await verifySecondFactor(db, user.id, code, now)).toBeNull();
    expect(await verifySecondFactor(db, user.id, "123456", now)).toBeNull();

    expect(await verifySecondFactor(db, user.id, recoveryCodes[0]!.toUpperCase())).toBe("recovery");
    expect(await verifySecondFactor(db, user.id, recoveryCodes[0])).toBeNull();
    expect((await twoFactorStatus(db, user.id)).recoveryLeft).toBe(9);
    expect(await verifySecondFactor(db, user.id, "")).toBeNull();
  });

  it("turns off only with the password and a code", async () => {
    const user = await makeUser();
    const { recoveryCodes } = await enable(user);
    expect(await disableTwoFactor(db, user, { password: "wrong-password", code: recoveryCodes[0] })).toMatchObject({ ok: false, fields: { password: expect.any(String) } });
    expect(await disableTwoFactor(db, user, { password: PASSWORD, code: "000000" })).toMatchObject({ ok: false, fields: { code: expect.any(String) } });
    expect(await disableTwoFactor(db, user, { password: PASSWORD, code: recoveryCodes[1] })).toMatchObject({ ok: true });
    expect(await hasTwoFactor(db, user.id)).toBe(false);
    expect(await mailsTo(user.email)).toContain("Test FM: Two-factor sign-in was turned off");
  });

  it("makes new recovery codes with a code from the app, and the old ones stop working", async () => {
    const user = await makeUser();
    const now = Date.now();
    const { secret, recoveryCodes } = await enable(user, now - 60_000);
    expect(await replaceRecoveryCodes(db, user, recoveryCodes[0])).toMatchObject({ ok: false });
    const fresh = await replaceRecoveryCodes(db, user, totpAt(secret, timeStep(Date.now())));
    expect(fresh.recoveryCodes).toHaveLength(10);
    expect(await verifySecondFactor(db, user.id, recoveryCodes[1])).toBeNull();
    expect(await verifySecondFactor(db, user.id, fresh.recoveryCodes![0])).toBe("recovery");
  });

  it("can be required for the whole team, by an owner who uses it", async () => {
    const owner = await makeUser();
    const editor = await makeUser("editor");
    expect(await saveSecurityPolicy(db, owner, { requireTwoFactor: true })).toMatchObject({ ok: false, message: expect.stringContaining("your own account first") });
    const { recoveryCodes } = await enable(owner);
    expect(await saveSecurityPolicy(db, editor, { requireTwoFactor: true })).toMatchObject({ ok: false });
    expect(await saveSecurityPolicy(db, owner, { requireTwoFactor: true })).toMatchObject({ ok: true });
    expect(await loadSecurityPolicy(db)).toEqual({ requireTwoFactor: true });
    expect(await mustSetUpTwoFactor(db, editor)).toBe(true);
    expect(await mustSetUpTwoFactor(db, owner)).toBe(false);
    // While the rule stands, nobody can turn theirs off.
    expect(await disableTwoFactor(db, owner, { password: PASSWORD, code: recoveryCodes[0] })).toMatchObject({ ok: false, message: expect.stringContaining("requires") });
    expect(await hasTwoFactor(db, owner.id)).toBe(true);
  });

  it("can be reset for someone who lost their phone, by the people allowed to manage them", async () => {
    const owner = await makeUser();
    const admin = await makeUser("administrator");
    const editor = await makeUser("editor");
    await enable(editor);
    await enable(owner);
    expect(await resetUserTwoFactor({ db, user: admin }, owner.id)).toMatchObject({ ok: false });
    expect(await resetUserTwoFactor({ db, user: admin }, editor.id)).toMatchObject({ ok: true });
    expect(await hasTwoFactor(db, editor.id)).toBe(false);
    expect(await resetUserTwoFactor({ db, user: admin }, editor.id)).toMatchObject({ ok: false });
    expect(await mailsTo(editor.email)).toContain("Test FM: Two-factor sign-in was reset");
  });
});

describe("owner recovery", () => {
  const TOKEN = "the-server-setup-token-from-env";

  it("needs the setup token, works only for owners, and resets everything that locked them out", async () => {
    const owner = await makeUser();
    const editor = await makeUser("editor");
    await enable(owner);
    await db.sessions.create({ tokenHash: createHash("sha256").update(randomUUID()).digest("hex"), userId: owner.id, expiresAt: new Date(Date.now() + 60_000) });

    expect(await recoverOwnerAccount(db, { token: "wrong-token", email: owner.email }, TOKEN)).toMatchObject({ ok: false, message: "That setup token is not correct." });
    expect(await recoverOwnerAccount(db, { token: TOKEN, email: editor.email }, TOKEN)).toMatchObject({ ok: false });
    expect(await recoverOwnerAccount(db, { token: TOKEN, email: "nobody@example.com" }, TOKEN)).toMatchObject({ ok: false });

    const result = await recoverOwnerAccount(db, { token: TOKEN, email: owner.email.toUpperCase() }, TOKEN);
    expect(result).toMatchObject({ ok: true, temporaryPassword: expect.stringMatching(/^[\w-]{20}$/) });
    expect(await hasTwoFactor(db, owner.id)).toBe(false);
    expect(await db.sessions.listByUser(owner.id)).toEqual([]);
    const updated = await db.users.findById(owner.id);
    expect(await verifyPassword(updated!.passwordHash, result.temporaryPassword!)).toBe(true);
    expect(await mailsTo(owner.email)).toContain("Test FM: Your owner account was recovered");
  });

  it("refuses a code it cannot check, rather than failing, if the encryption key changed", async () => {
    const user = await makeUser();
    const { secret } = await enable(user, Date.now() - 60_000);
    vi.stubEnv("ENCRYPTION_KEY", "78".repeat(32));
    vi.resetModules();
    try {
      const { verifySecondFactor: verifyWithNewKey } = await import("./two-factor");
      await expect(verifyWithNewKey(db, user.id, totpAt(secret, timeStep(Date.now())))).resolves.toBeNull();
    } finally {
      vi.stubEnv("ENCRYPTION_KEY", "56".repeat(32));
      vi.resetModules();
    }
  });
});

describe("devices", () => {
  const hash = () => createHash("sha256").update(randomUUID()).digest("hex");
  const future = () => new Date(Date.now() + 60_000);

  it("lists only your own live sessions, and marks this one", async () => {
    const user = await makeUser();
    const other = await makeUser();
    const current = await db.sessions.create({ tokenHash: hash(), userId: user.id, userAgent: WINDOWS_EDGE, expiresAt: future() });
    await db.sessions.create({ tokenHash: hash(), userId: user.id, userAgent: IPHONE_SAFARI, expiresAt: future() });
    await db.sessions.create({ tokenHash: hash(), userId: user.id, userAgent: IPHONE_SAFARI, expiresAt: new Date(Date.now() - 1000) });
    await db.sessions.create({ tokenHash: hash(), userId: other.id, expiresAt: future() });

    const listed = await listOwnSessions(db, user.id, current.id);
    expect(listed.map((session) => [session.device, session.current]).toSorted()).toEqual([
      ["Edge on Windows", true],
      ["Safari on iPhone", false],
    ]);
  });

  it("signs out one of your devices, never someone else's or the one in use", async () => {
    const user = await makeUser();
    const other = await makeUser();
    const current = await db.sessions.create({ tokenHash: hash(), userId: user.id, expiresAt: future() });
    const phone = await db.sessions.create({ tokenHash: hash(), userId: user.id, expiresAt: future() });
    const theirs = await db.sessions.create({ tokenHash: hash(), userId: other.id, expiresAt: future() });
    expect(await signOutOwnSession(db, user, theirs.id, current.id)).toMatchObject({ ok: false });
    expect(await signOutOwnSession(db, user, current.id, current.id)).toMatchObject({ ok: false });
    expect(await signOutOwnSession(db, user, phone.id, current.id)).toMatchObject({ ok: true });
    expect((await db.sessions.listByUser(user.id)).map((session) => session.id)).toEqual([current.id]);
    expect(await db.sessions.listByUser(other.id)).toHaveLength(1);
  });

  it("signs out every other device at once", async () => {
    const user = await makeUser();
    const current = await db.sessions.create({ tokenHash: hash(), userId: user.id, expiresAt: future() });
    await db.sessions.create({ tokenHash: hash(), userId: user.id, expiresAt: future() });
    await db.sessions.create({ tokenHash: hash(), userId: user.id, expiresAt: future() });
    expect(await signOutOtherOwnSessions(db, user, current.id)).toMatchObject({ ok: true, message: "Signed out 2 other devices." });
    expect((await db.sessions.listByUser(user.id)).map((session) => session.id)).toEqual([current.id]);
  });

  it("names devices people recognise", () => {
    expect(describeDevice(WINDOWS_EDGE)).toBe("Edge on Windows");
    expect(describeDevice(IPHONE_SAFARI)).toBe("Safari on iPhone");
    expect(describeDevice("Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36")).toBe("Chrome on Android");
    expect(describeDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0; rv:140.0) Gecko/20100101 Firefox/140.0")).toBe("Firefox on macOS");
    expect(describeDevice(null)).toBe("An unknown device");
  });
});

describe("sign-in alerts", () => {
  it("records each sign-in, and emails about a device the account has not used before", async () => {
    const user = await makeUser();
    await recordSignIn(db, user, WINDOWS_EDGE);
    await recordSignIn(db, user, WINDOWS_EDGE);
    expect(await mailsTo(user.email)).toEqual([]);
    await recordSignIn(db, user, IPHONE_SAFARI);
    expect(await mailsTo(user.email)).toEqual(["Test FM: New sign-in on Safari on iPhone"]);
    const { items } = await db.activityLogs.list({ actorId: user.id });
    expect(items.filter((item) => item.action === "auth.signed_in")).toHaveLength(3);
  });

  it("warns after a recovery code is used", async () => {
    const user = await makeUser();
    await enable(user);
    await recordSignIn(db, user, WINDOWS_EDGE, "recovery");
    expect(await mailsTo(user.email)).toContain("Test FM: A recovery code was used");
  });

  it("warns once when someone keeps guessing a password, and ignores unknown addresses", async () => {
    const user = await makeUser();
    const now = Date.now();
    for (let attempt = 0; attempt < 25; attempt += 1) await recordFailedSignIn(db, user.email, now + attempt);
    await recordFailedSignIn(db, "nobody@example.com", now);
    expect((await mailsTo(user.email)).filter((subject) => subject.includes("trying to sign in"))).toHaveLength(1);
    const { items } = await db.activityLogs.list({}, { perPage: 100 });
    expect(items.filter((item) => item.action === "auth.sign_in_failed" && item.entityId === user.id)).toHaveLength(20);
    expect(items.some((item) => item.summary.includes("nobody@example.com"))).toBe(false);
  });

  it("warns when the password was right but the code was wrong, three times", async () => {
    const user = await makeUser();
    const now = Date.now();
    await recordFailedCode(db, user, now);
    await recordFailedCode(db, user, now + 1);
    expect(await mailsTo(user.email)).toEqual([]);
    await recordFailedCode(db, user, now + 2);
    expect(await mailsTo(user.email)).toEqual(["Test FM: Your password was used, but the code was wrong"]);
  });

  it("starts counting again after a good sign-in", async () => {
    const user = await makeUser();
    const now = Date.now();
    for (let attempt = 0; attempt < 9; attempt += 1) await recordFailedSignIn(db, user.email, now + attempt);
    await recordSignIn(db, user, WINDOWS_EDGE);
    await recordFailedSignIn(db, user.email, now + 20);
    expect((await mailsTo(user.email)).some((subject) => subject.includes("trying to sign in"))).toBe(false);
  });
});

describe("security checklist", () => {
  it("names the weak spots, worst first", async () => {
    const checks = await securityChecks(db, { azuracastUrl: "http://radio.example.com" });
    expect(checks[0]?.ok).toBe(false);
    expect(checks.map((check) => check.label)).toEqual(
      expect.arrayContaining([expect.stringMatching(/^\d+ of \d+ team accounts use two-factor sign-in$/), "Two-factor sign-in is optional for the team", "AzuraCast is reached over plain http, so its API key travels unencrypted"]),
    );
    expect((await securityChecks(db, { azuracastUrl: "https://radio.example.com" })).find((check) => check.label.startsWith("AzuraCast"))).toMatchObject({ ok: true });
  });

  it("points out accounts nobody has used for a long time", async () => {
    const stale = await makeUser("viewer");
    await db.users.update(stale.id, { lastLoginAt: new Date(Date.now() - 120 * 24 * 60 * 60 * 1000) });
    const checks = await securityChecks(db, { azuracastUrl: null });
    expect(checks.find((check) => check.label.includes("not been used for 90 days"))).toMatchObject({ ok: false });
    expect(checks.some((check) => check.label.startsWith("AzuraCast"))).toBe(false);
  });
});

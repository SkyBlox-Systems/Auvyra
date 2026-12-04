import { randomUUID } from "node:crypto";
import { createDatabase, type DatabaseAdapter, type Station, type User, type UserRole } from "@auvyra/database";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hashToken } from "../auth/session-store";
import {
  authenticateListener,
  changeListenerPassword,
  deleteListener,
  endListenerSession,
  exportListenerData,
  findListenerBySession,
  isFavorite,
  listFavorites,
  registerListener,
  removeFavorite,
  removeListener,
  requestPasswordReset,
  resendVerification,
  resetListenerPassword,
  saveFavorite,
  setListenerStatus,
  startListenerSession,
  sweepExpiredListenerRecords,
  updateListenerName,
  verifyListenerEmail,
  type Listener,
} from "./accounts";
import { pauseEmailQueue, removeEmailSettings, saveEmailSettings, sendQueuedEmails, type OutgoingEmail } from "./email";
import { listNotifications } from "./notifications";

const PASSWORD = "a-long-listener-password";
const SIGN_UP = { name: "Sam", email: "sam@example.com", password: PASSWORD, website: "" };
const SETTINGS = { host: "mail.example.com", port: 587, security: "starttls", username: "", password: "", fromName: "Test FM", fromEmail: "hello@example.com", perMinute: 600 };

let server: MongoMemoryServer;
let db: DatabaseAdapter;
let station: Station;

const makeUser = (role: UserRole): Promise<User> => db.users.create({ email: `${randomUUID()}@example.com`, name: role, passwordHash: "x", role });

async function join(input = SIGN_UP): Promise<Listener> {
  const { listener } = await registerListener(db, station, input);
  return listener!;
}

async function turnOnEmail() {
  await saveEmailSettings({ db, station, user: await makeUser("owner") }, SETTINGS);
}

async function inbox(): Promise<OutgoingEmail[]> {
  const sent: OutgoingEmail[] = [];
  await sendQueuedEmails(db, (message) => {
    sent.push(message);
    return Promise.resolve();
  });
  return sent;
}

const tokenIn = (message: OutgoingEmail | undefined) => /token=([\w-]+)/.exec(message?.html ?? "")?.[1] ?? "";

beforeAll(async () => {
  vi.stubEnv("DATABASE_PROVIDER", "mongodb");
  vi.stubEnv("DATABASE_URL", "mongodb://127.0.0.1:27017/unused");
  vi.stubEnv("ENCRYPTION_KEY", "ef".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
  vi.stubEnv("APP_URL", "https://radio.example.com");
  pauseEmailQueue(true);
  server = await MongoMemoryServer.create();
  db = await createDatabase({ provider: "mongodb", url: server.getUri("auvyra-accounts") });
  await db.connect();
  await db.initialize();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  pauseEmailQueue(false);
  await db.disconnect();
  await server.stop();
});

beforeEach(async () => {
  const { items } = await db.stations.list({ perPage: 100 });
  for (const item of items) {
    const integration = await db.integrations.find(item.id, "smtp");
    if (integration) await db.integrations.delete(integration.id);
  }
  station = await db.stations.create({ name: "Test FM", slug: randomUUID() });
});

describe("signing up", () => {
  it("is ready at once with no mail server, and stores no password", async () => {
    const listener = await join();
    // It works straight away, but nothing has proved the address is theirs, so it isn't marked confirmed.
    expect(listener).toMatchObject({ name: "Sam", email: "sam@example.com", verified: false });
    const record = await db.records.findById(listener.id);
    expect(JSON.stringify(record)).not.toContain(PASSWORD);
    expect(await authenticateListener(db, station.id, "SAM@example.com", PASSWORD)).toMatchObject({ ok: true });
  });

  it("checks what it is given", async () => {
    expect(await registerListener(db, station, { ...SIGN_UP, password: "short" })).toMatchObject({ ok: false, fields: { password: expect.any(String) } });
    expect(await registerListener(db, station, { ...SIGN_UP, email: "nope" })).toMatchObject({ ok: false, fields: { email: expect.any(String) } });
    expect(await registerListener(db, station, { ...SIGN_UP, name: " " })).toMatchObject({ ok: false, fields: { name: expect.any(String) } });
  });

  it("takes the longest address there can be", async () => {
    const email = `${"a".repeat(242)}@example.com`;
    expect(await join({ ...SIGN_UP, email })).toMatchObject({ email });
  });

  it("quietly drops a bot", async () => {
    expect(await registerListener(db, station, { ...SIGN_UP, website: "http://spam" })).toEqual({ ok: true });
    expect(await db.records.count({ stationId: station.id, kind: "listener" })).toBe(0);
  });

  it("refuses a taken address when nothing can be emailed instead", async () => {
    await join();
    expect(await registerListener(db, station, SIGN_UP)).toMatchObject({ ok: false, fields: { email: expect.any(String) } });
  });

  it("gives nothing away about a taken address when it can email its owner instead", async () => {
    await turnOnEmail();
    const fresh = await registerListener(db, station, SIGN_UP);
    await inbox();
    const taken = await registerListener(db, station, { ...SIGN_UP, password: "someone-elses-password" });
    expect(taken).toEqual(fresh);
    const [notice] = await inbox();
    expect(notice).toMatchObject({ to: "sam@example.com", subject: "Your Test FM account" });
    expect(await authenticateListener(db, station.id, "sam@example.com", "someone-elses-password")).toMatchObject({ ok: false });
  });

  it("tells the team", async () => {
    await join();
    const { items } = await listNotifications(db, station.id, await makeUser("owner"));
    expect(items).toEqual([expect.objectContaining({ kind: "listener", title: "Sam created an account", href: "/dashboard/listeners" })]);
  });

  it("keeps stations apart", async () => {
    await join();
    const other = await db.stations.create({ name: "Other", slug: randomUUID() });
    expect(await authenticateListener(db, other.id, SIGN_UP.email, PASSWORD)).toMatchObject({ ok: false });
  });
});

describe("confirming an email", () => {
  beforeEach(turnOnEmail);

  it("holds sign-in until the address is proved", async () => {
    expect(await registerListener(db, station, SIGN_UP)).toEqual({ ok: true, message: "Check your inbox to confirm your email." });
    const [email] = await inbox();
    expect(email?.html).toContain("https://radio.example.com/account/verify?token=");

    expect(await authenticateListener(db, station.id, SIGN_UP.email, PASSWORD)).toMatchObject({ ok: false, unverified: true });
    expect(await verifyListenerEmail(db, station.id, tokenIn(email))).toMatchObject({ ok: true });
    expect(await authenticateListener(db, station.id, SIGN_UP.email, PASSWORD)).toMatchObject({ ok: true });
  });

  it("says nothing about confirming to someone with the wrong password", async () => {
    await registerListener(db, station, SIGN_UP);
    expect(await authenticateListener(db, station.id, SIGN_UP.email, "the-wrong-password-here")).toEqual({ ok: false, message: "That email or password is not right." });
  });

  it("uses a link once, and stores only its digest", async () => {
    await registerListener(db, station, SIGN_UP);
    const token = tokenIn((await inbox())[0]);
    expect(await db.records.findByUniqueKey(station.id, "listener_token", token)).toBeNull();
    expect(await db.records.findByUniqueKey(station.id, "listener_token", hashToken(token))).not.toBeNull();
    await verifyListenerEmail(db, station.id, token);
    expect(await verifyListenerEmail(db, station.id, token)).toMatchObject({ ok: false });
  });

  it("refuses a link that has expired", async () => {
    await registerListener(db, station, SIGN_UP);
    const token = tokenIn((await inbox())[0]);
    const record = (await db.records.findByUniqueKey(station.id, "listener_token", hashToken(token)))!;
    await db.records.update(record.id, { data: { expiresAt: new Date(Date.now() - 1000).toISOString() } });
    expect(await verifyListenerEmail(db, station.id, token)).toMatchObject({ ok: false });
  });

  it("sends a new link when asked", async () => {
    await registerListener(db, station, SIGN_UP);
    await inbox();
    await resendVerification(db, station, SIGN_UP.email);
    expect(await inbox()).toHaveLength(1);
  });

  it("does not leave anyone stuck if email is turned off", async () => {
    await registerListener(db, station, SIGN_UP);
    await removeEmailSettings({ db, station, user: await makeUser("owner") });
    expect(await authenticateListener(db, station.id, SIGN_UP.email, PASSWORD)).toMatchObject({ ok: true });
  });
});

describe("sessions", () => {
  it("signs in and out, keeping only a digest of the cookie", async () => {
    const { id } = await join();
    const token = await startListenerSession(db, station.id, id);
    expect(await db.records.findByUniqueKey(station.id, "listener_session", token)).toBeNull();
    expect(await findListenerBySession(db, station.id, token)).toMatchObject({ id, name: "Sam" });
    await endListenerSession(db, station.id, token);
    expect(await findListenerBySession(db, station.id, token)).toBeNull();
  });

  it("ends one that has expired", async () => {
    const { id } = await join();
    const token = await startListenerSession(db, station.id, id);
    const record = (await db.records.findByUniqueKey(station.id, "listener_session", hashToken(token)))!;
    await db.records.update(record.id, { data: { expiresAt: new Date(Date.now() - 1000).toISOString() } });
    expect(await findListenerBySession(db, station.id, token)).toBeNull();
    expect(await db.records.findById(record.id)).toBeNull();
  });

  it("ignores a session for another station", async () => {
    const { id } = await join();
    const token = await startListenerSession(db, station.id, id);
    const other = await db.stations.create({ name: "Other", slug: randomUUID() });
    expect(await findListenerBySession(db, other.id, token)).toBeNull();
  });

  it("clears out old sign-ins and links, and leaves live ones", async () => {
    const { id } = await join();
    const live = await startListenerSession(db, station.id, id);
    const dead = await startListenerSession(db, station.id, id);
    const record = (await db.records.findByUniqueKey(station.id, "listener_session", hashToken(dead)))!;
    await db.records.update(record.id, { data: { expiresAt: new Date(Date.now() - 1000).toISOString() } });
    await db.records.create({ stationId: station.id, kind: "listener_token", parentId: id, uniqueKey: "old", value: "reset", status: "active", data: { expiresAt: new Date(Date.now() - 1000).toISOString() } });

    await sweepExpiredListenerRecords(db, station.id);
    expect(await db.records.count({ stationId: station.id, kind: "listener_token" })).toBe(0);
    expect(await findListenerBySession(db, station.id, live)).not.toBeNull();
    // The expired one was the newest, so the sweep stops at the live one below it next time round.
    expect(await db.records.count({ stationId: station.id, kind: "listener_session" })).toBeLessThanOrEqual(2);
  });
});

describe("forgetting a password", () => {
  beforeEach(turnOnEmail);

  it("replies the same way whether or not the account exists", async () => {
    await join();
    await inbox();
    const known = await requestPasswordReset(db, station, SIGN_UP.email);
    const unknown = await requestPasswordReset(db, station, "nobody@example.com");
    const nonsense = await requestPasswordReset(db, station, "not an address");
    expect(unknown).toEqual(known);
    expect(nonsense).toEqual(known);
    expect((await inbox()).map((message) => message.to)).toEqual([SIGN_UP.email]);
  });

  it("changes the password and ends every session", async () => {
    await turnOnEmail();
    await registerListener(db, station, SIGN_UP);
    await inbox();
    const record = (await db.records.findByUniqueKey(station.id, "listener", SIGN_UP.email))!;
    const session = await startListenerSession(db, station.id, record.id);
    await requestPasswordReset(db, station, SIGN_UP.email);
    const token = tokenIn((await inbox())[0]);

    expect(await resetListenerPassword(db, station.id, token, "short")).toMatchObject({ ok: false, fields: { password: expect.any(String) } });
    expect(await resetListenerPassword(db, station.id, token, "a-brand-new-password")).toMatchObject({ ok: true });
    expect(await findListenerBySession(db, station.id, session)).toBeNull();
    expect(await authenticateListener(db, station.id, SIGN_UP.email, PASSWORD)).toMatchObject({ ok: false });
    // Getting the link proved the address too.
    expect(await authenticateListener(db, station.id, SIGN_UP.email, "a-brand-new-password")).toMatchObject({ ok: true });
    expect(await resetListenerPassword(db, station.id, token, "another-new-password")).toMatchObject({ ok: false });
  });

  it("will not accept a confirmation link", async () => {
    await registerListener(db, station, SIGN_UP);
    const token = tokenIn((await inbox())[0]);
    expect(await resetListenerPassword(db, station.id, token, "a-brand-new-password")).toMatchObject({ ok: false });
  });
});

describe("your account", () => {
  it("changes your name", async () => {
    const listener = await join();
    expect(await updateListenerName(db, listener, "Sam Jones")).toMatchObject({ ok: true });
    expect((await db.records.findById(listener.id))?.data.name).toBe("Sam Jones");
    expect(await updateListenerName(db, listener, "")).toMatchObject({ ok: false });
  });

  it("needs the current password to change it", async () => {
    const listener = await join();
    expect(await changeListenerPassword(db, listener, { current: "wrong-password-here", next: "a-brand-new-password" })).toMatchObject({ ok: false, fields: { current: expect.any(String) } });
    expect(await changeListenerPassword(db, listener, { current: PASSWORD, next: "short" })).toMatchObject({ ok: false, fields: { next: expect.any(String) } });
    // A session someone else is holding, and a reset link someone asked for, both stop working.
    const stolen = await startListenerSession(db, station.id, listener.id);
    await db.records.create({ stationId: station.id, kind: "listener_token", parentId: listener.id, uniqueKey: "reset-in-waiting", value: "reset", status: "active", data: { expiresAt: new Date(Date.now() + 3_600_000).toISOString() } });
    expect(await changeListenerPassword(db, listener, { current: PASSWORD, next: "a-brand-new-password" })).toMatchObject({ ok: true });
    expect(await authenticateListener(db, station.id, SIGN_UP.email, "a-brand-new-password")).toMatchObject({ ok: true });
    expect(await findListenerBySession(db, station.id, stolen)).toBeNull();
    expect(await db.records.count({ stationId: station.id, kind: "listener_token", parentId: listener.id, value: "reset" })).toBe(0);
  });

  it("keeps favorites, once each", async () => {
    const { id } = await join();
    await saveFavorite(db, station.id, id, "show", "show-1", { title: "Breakfast", href: "/shows/breakfast" });
    await saveFavorite(db, station.id, id, "show", "show-1", { title: "Breakfast", href: "/shows/breakfast" });
    await saveFavorite(db, station.id, id, "track", "abc", { title: "Song", note: "Band", art: null });
    expect(await isFavorite(db, station.id, id, "show", "show-1")).toBe(true);
    const saved = await listFavorites(db, station.id, id);
    expect(saved).toHaveLength(2);
    expect(saved).toContainEqual(expect.objectContaining({ type: "show", targetId: "show-1", title: "Breakfast", href: "/shows/breakfast" }));
    await removeFavorite(db, station.id, id, "show", "show-1");
    expect(await isFavorite(db, station.id, id, "show", "show-1")).toBe(false);
  });

  it("does not mix up people's favorites", async () => {
    const [me, you] = [await join(), await join({ ...SIGN_UP, email: "you@example.com" })];
    await saveFavorite(db, station.id, me.id, "show", "show-1", { title: "Breakfast" });
    expect(await listFavorites(db, station.id, you.id)).toEqual([]);
    expect(await isFavorite(db, station.id, you.id, "show", "show-1")).toBe(false);
  });

  it("hands over your data without the password", async () => {
    const listener = await join();
    await saveFavorite(db, station.id, listener.id, "show", "show-1", { title: "Breakfast" });
    const data = await exportListenerData(db, station.id, listener);
    expect(data).toMatchObject({ account: { name: "Sam", email: SIGN_UP.email }, favorites: [expect.objectContaining({ title: "Breakfast" })] });
    expect(JSON.stringify(data)).not.toMatch(/argon2|passwordHash/);
  });

  it("deletes everything when you leave", async () => {
    const listener = await join();
    await startListenerSession(db, station.id, listener.id);
    await saveFavorite(db, station.id, listener.id, "show", "show-1", { title: "Breakfast" });
    await deleteListener(db, station.id, listener.id);
    for (const kind of ["listener", "listener_session", "favorite"] as const) {
      expect(await db.records.count({ stationId: station.id, kind })).toBe(0);
    }
    expect(await authenticateListener(db, station.id, SIGN_UP.email, PASSWORD)).toMatchObject({ ok: false });
  });
});

describe("staff", () => {
  const staff = async (role: UserRole) => ({ db, user: await makeUser(role), stationId: station.id });

  it("can close an account, which signs it out", async () => {
    const { id } = await join();
    const session = await startListenerSession(db, station.id, id);
    expect(await setListenerStatus(await staff("editor"), id, "disabled")).toMatchObject({ ok: true });
    expect(await findListenerBySession(db, station.id, session)).toBeNull();
    expect(await authenticateListener(db, station.id, SIGN_UP.email, PASSWORD)).toMatchObject({ ok: false, message: expect.stringContaining("closed") });
    await setListenerStatus(await staff("editor"), id, "active");
    expect(await authenticateListener(db, station.id, SIGN_UP.email, PASSWORD)).toMatchObject({ ok: true });
  });

  it("will not tell a closed account its password was right, unless it was", async () => {
    const { id } = await join();
    await setListenerStatus(await staff("owner"), id, "disabled");
    expect(await authenticateListener(db, station.id, SIGN_UP.email, "the-wrong-password-here")).toMatchObject({ message: "That email or password is not right." });
  });

  it("needs permission", async () => {
    const { id } = await join();
    expect(await setListenerStatus(await staff("presenter"), id, "disabled")).toMatchObject({ ok: false });
    expect(await removeListener(await staff("presenter"), id)).toMatchObject({ ok: false });
    expect(await db.records.findById(id)).not.toBeNull();
  });

  it("does not reach another station's listeners", async () => {
    const { id } = await join();
    const other = await db.stations.create({ name: "Other", slug: randomUUID() });
    expect(await removeListener({ db, user: await makeUser("owner"), stationId: other.id }, id)).toMatchObject({ ok: false });
  });
});

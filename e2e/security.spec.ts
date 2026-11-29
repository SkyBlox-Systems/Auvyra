// Security tests: a fresh station is set up, then attacked the way a stranger, a low-privilege team
// member and a hostile listener would. Run by itself, on an empty database:
//
//   E2E_ENGINE=sqlite pnpm exec playwright test security.spec.ts
//
// The journey leaves the station set up with a changed password, so this file skips itself when
// it is run after it.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setOwnerRole } from "./database";
import { AZURACAST_URL, BASE_URL, ENCRYPTION_KEY, SETUP_TOKEN } from "./environment";

const EMAIL = "owner@example.com";
const PASSWORD = "a-long-test-password";
const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.join(here, "../apps/web");

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let page: Page;
let fresh = true;

/** Every file below a folder, as paths from that folder with forward slashes. */
function walk(folder: string, prefix = ""): string[] {
  return readdirSync(folder).flatMap((name) => {
    const full = path.join(folder, name);
    return statSync(full).isDirectory() ? walk(full, `${prefix}${name}/`) : [`${prefix}${name}`];
  });
}

/** Dashboard pages with a fixed address, read from the code, so a new page is tested without anyone remembering to add it. */
const dashboardPages = [
  ...walk(path.join(web, "app/dashboard"))
    .filter((file) => file.endsWith("page.tsx") && !file.includes("["))
    .map((file) => `/dashboard/${file.replace(/\/?page\.tsx$/, "")}`.replace(/\/$/, "")),
  "/builder",
  "/desk",
];

/** API routes that are for the signed-in team only. */
const privateApis = walk(path.join(web, "app/api"))
  .filter((file) => file.endsWith("route.ts") && /^(dashboard|system|account)\//.test(file))
  .map((file) => `/api/${file.replace(/\/route\.ts$/, "").replace("[name]", "auvyra-backup-x-20260101-000000.json")}`);

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({ baseURL: BASE_URL });
  page = await context.newPage();
  await page.goto("/");
  fresh = /\/setup$/.test(page.url());
  if (!fresh) return;

  // The setup wizard, as an owner would run it.
  await page.locator('input[type="password"]').fill(SETUP_TOKEN);
  await page.getByRole("button", { name: "Begin" }).click();
  await expect(page.getByRole("heading", { name: "System check" })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Database" })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.locator('[name="name"]').fill("Test Owner");
  await page.locator('[name="email"]').fill(EMAIL);
  await page.locator('[name="password"]').fill(PASSWORD);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.locator('[name="stationName"]').fill("Night Harbor FM");
  await page.getByRole("button", { name: "Create account and station" }).click();
  await expect(page.getByRole("heading", { name: "Connect AzuraCast" })).toBeVisible();
  await page.locator("#baseUrl").fill(AZURACAST_URL);
  await page.locator("#apiKey").fill("good-key");
  await page.getByRole("button", { name: "Test connection" }).click();
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByRole("heading", { name: "Choose your look" })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Go to the dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test.beforeEach(() => {
  test.skip(!fresh, "The station was already set up. Run security.spec.ts by itself, on an empty database.");
});

test.afterAll(async () => {
  if (fresh) await setOwnerRole("owner").catch(() => undefined);
  await context?.close();
});

test.describe("a stranger", () => {
  test("is turned away from every dashboard page and private API", async ({ request }) => {
    expect(dashboardPages.length).toBeGreaterThan(40);
    for (const address of dashboardPages) {
      const response = await request.get(address, { maxRedirects: 0 });
      expect([302, 303, 307, 308], `${address} answered ${response.status()}`).toContain(response.status());
      expect(response.headers().location, address).toMatch(/\/login/);
      expect(await response.text(), address).not.toContain("Test Owner");
    }
    expect(privateApis.length).toBeGreaterThanOrEqual(7);
    for (const address of privateApis) {
      for (const method of ["GET", "POST"] as const) {
        const response = await request.fetch(address, { method, maxRedirects: 0, data: method === "POST" ? {} : undefined });
        // Refused, sent to sign in, or not offered for that method. Never an answer.
        expect([302, 303, 307, 401, 403, 404, 405], `${method} ${address} answered ${response.status()}`).toContain(response.status());
        const body = await response.text();
        for (const secret of [EMAIL, "good-key", "Test Owner"]) expect(body, `${method} ${address}`).not.toContain(secret);
      }
    }
  });

  test("cannot run setup again, or use the setup token for anything once setup is done", async ({ request }) => {
    const again = await request.get("/setup", { maxRedirects: 0 });
    expect([302, 303, 307]).toContain(again.status());
    expect(await (await request.get("/login")).text()).not.toContain(SETUP_TOKEN);
  });

  test("gets no private details from anything the public can read", async ({ request }) => {
    for (const address of ["/", "/listen", "/schedule", "/api/public/player", "/api/public/likes", "/api/app/v1/station", "/api/app/v1/now-playing", "/api/app/v1/schedule", "/api/app/v1/news", "/api/chat", "/feed.xml", "/sitemap.xml", "/robots.txt", "/manifest.webmanifest", "/api/health"]) {
      const response = await request.get(address);
      const body = await response.text();
      for (const secret of [EMAIL, "good-key", ENCRYPTION_KEY, SETUP_TOKEN, PASSWORD, "passwordHash", "argon2", "/api/station/7"]) expect(body, `${address} leaked ${secret}`).not.toContain(secret);
    }
  });

  test("cannot read files by climbing out of a folder", async ({ request }) => {
    for (const address of [
      "/media/..%2F..%2F.env",
      "/media/%2e%2e%2f%2e%2e%2fpackage.json",
      "/media/....//....//.env",
      "/demo-art/..%2F..%2F.env",
      "/api/system/backups/..%2F..%2F.env",
      "/_next/static/..%2F..%2F..%2F.env",
      "/.env",
      "/.git/config",
      "/package.json",
      "/data/auvyra.sqlite",
    ]) {
      const response = await request.get(address, { maxRedirects: 0 });
      expect(response.status(), address).not.toBe(200);
      const body = await response.text();
      for (const marker of ["ENCRYPTION_KEY", "SETUP_TOKEN", '"dependencies"', "[core]", "SQLite format"]) expect(body, address).not.toContain(marker);
    }
  });

  test("gets a plain refusal, not a crash, for an address that can't be read", async ({ request }) => {
    // Bytes that aren't text, half a character, and a stray %. Next's own router answered these with
    // "Internal Server Error" and no page, anywhere on the station.
    for (const address of ["/%ff", "/news/%ff", "/shows/%E0%A4%A/calendar.ics", "/media/%zz", "/api/system/backups/%ff", "/dashboard/%ff", "/p/100%", "/_next/static/%ff"]) {
      const response = await request.get(address, { maxRedirects: 0 });
      expect(response.status(), address).toBe(400);
      expect(await response.text(), address).toContain("That address isn't valid.");
    }
    // An address with an accent or a space in it is still an ordinary one, and the dashboard is still closed.
    expect((await request.get("/news/caf%C3%A9%20night")).status()).toBe(404);
    const dashboard = await request.get("/dashboard/caf%C3%A9", { maxRedirects: 0 });
    expect(dashboard.headers().location).toMatch(/\/login/);
    const encoded = await request.get("/%64ashboard/users", { maxRedirects: 0 });
    expect(encoded.status(), "an encoded letter doesn't get past the sign-in").not.toBe(200);
  });

  test("cannot make a signed-in person's browser act for another website", async () => {
    // The session cookie is not sent on another site's form posts, and cannot be read by scripts.
    const session = (await context.cookies()).find((cookie) => cookie.name === "auvyra_session");
    expect(session).toMatchObject({ httpOnly: true, sameSite: "Lax" });
    // Even with the cookie, a request that says it came from elsewhere is refused.
    for (const address of ["/api/dashboard/live", "/api/system/import"]) {
      const response = await page.request.post(address, { headers: { Origin: "https://evil.example" }, data: {}, maxRedirects: 0 });
      expect([400, 403], `${address} answered ${response.status()}`).toContain(response.status());
    }
    // Server actions are checked the same way by the framework: a made-up one from elsewhere does nothing.
    const action = await page.request.post("/dashboard", { headers: { Origin: "https://evil.example", "Next-Action": "0".repeat(40), "Content-Type": "text/plain;charset=UTF-8" }, data: "[]", maxRedirects: 0 });
    expect(action.status()).not.toBe(200);
  });

  test("cannot be sent somewhere else after signing in", async ({ browser }) => {
    for (const next of ["//evil.example", "https://evil.example", "/\\evil.example", "/dashboard/../../evil", "javascript:alert(1)", "/dashboard@evil.example"]) {
      const visitor = await browser.newContext({ baseURL: BASE_URL });
      const tab = await visitor.newPage();
      await tab.goto(`/login?next=${encodeURIComponent(next)}`);
      await tab.locator('[name="email"]').fill(EMAIL);
      await tab.locator('[name="password"]').fill(PASSWORD);
      await tab.getByRole("button", { name: "Sign in" }).click();
      await expect(tab, next).toHaveURL(`${BASE_URL}/dashboard`);
      await visitor.close();
    }
  });
});

test.describe("every page", () => {
  test("sends the headers that stop sniffing, framing and leaking where people came from", async ({ request }) => {
    for (const address of ["/", "/login", "/listen", "/api/public/player"]) {
      const headers = (await request.get(address)).headers();
      expect(headers["x-content-type-options"], address).toBe("nosniff");
      expect(headers["referrer-policy"], address).toBe("strict-origin-when-cross-origin");
      expect(headers["permissions-policy"], address).toContain("microphone=()");
      expect(headers["x-powered-by"], address).toBeUndefined();
    }
    // The dashboard, sign-in and setup can never be put in a frame, so nobody can be tricked into clicking through one.
    for (const address of ["/login", "/dashboard", "/builder", "/desk"]) {
      const headers = (await page.request.get(address)).headers();
      expect(headers["x-frame-options"], address).toBe("DENY");
      expect(headers["content-security-policy"], address).toContain("frame-ancestors 'none'");
    }
    // The public site can only be framed by itself.
    expect((await request.get("/")).headers()["content-security-policy"]).toContain("frame-ancestors 'self'");
  });

  test("ships nothing secret to the browser", () => {
    const folder = path.join(web, ".next/static");
    const files = walk(folder).filter((file) => /\.(js|css|json|map|txt)$/.test(file));
    expect(files.length).toBeGreaterThan(20);
    for (const file of files) {
      const text = readFileSync(path.join(folder, file), "utf8");
      for (const secret of [ENCRYPTION_KEY, SETUP_TOKEN, "good-key", "mongodb://", "postgresql://", "BEGIN PRIVATE KEY"]) expect(text.includes(secret), `${file} contains ${secret}`).toBe(false);
    }
  });
});

test.describe("a hostile listener", () => {
  const payloads = ['<img src=x onerror="window.__xss=1">', '"><script>window.__xss=1</script>', "<svg/onload=window.__xss=1>", "javascript:window.__xss=1", "{{constructor.constructor('window.__xss=1')()}}"];

  test("cannot plant a script through the contact form, shoutouts, search or chat", async ({ browser, request }) => {
    const fired: string[] = [];
    page.on("dialog", (dialog) => {
      fired.push(dialog.message());
      void dialog.dismiss();
    });

    // The contact form.
    const visitor = await browser.newContext({ baseURL: BASE_URL });
    const tab = await visitor.newPage();
    await tab.goto("/contact");
    await tab.getByLabel("Your name").fill(payloads[0]!);
    await tab.getByLabel("Email").fill("mallory@example.com");
    await tab.getByLabel("Message").fill(payloads.join("\n"));
    await tab.getByRole("button", { name: "Send message" }).click();
    await expect(tab.getByText("Your message is on its way")).toBeVisible();

    // Shoutouts, through the app's API, which takes the same input as the website's form.
    for (const payload of payloads.slice(0, 3)) {
      const response = await request.post("/api/app/v1/shoutouts", { data: { name: payload.slice(0, 40), message: `Hello ${payload}` } });
      expect([200, 400, 403, 429], `shoutout answered ${response.status()}`).toContain(response.status());
    }

    // Search shows what was typed back to the person who typed it.
    for (const payload of payloads) {
      await tab.goto(`/search?q=${encodeURIComponent(payload)}`);
      expect(await tab.evaluate(() => (window as unknown as { __xss?: number }).__xss), `search: ${payload}`).toBeUndefined();
    }
    await visitor.close();

    // Staff are the ones who open what listeners send, with the most to lose.
    for (const address of ["/dashboard/contact", "/dashboard/shoutouts", "/dashboard/studio", "/dashboard"]) {
      await page.goto(address);
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss), address).toBeUndefined();
    }
    await page.goto("/dashboard/contact");
    // It is there, as text.
    await expect(page.locator("main")).toContainText('<img src=x onerror="window.__xss=1">');
    expect(await page.locator("main img[src='x']").count()).toBe(0);
    expect(fired).toEqual([]);
  });

  test("cannot upload anything but a real picture", async () => {
    await page.goto("/dashboard/media");
    await page.waitForFunction(() => Object.keys(document.querySelector('[data-testid="media-input"]') ?? {}).some((key) => key.startsWith("__reactProps")));
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
    const hostile: { name: string; mimeType: string; buffer: Buffer }[] = [
      { name: "page.png", mimeType: "image/png", buffer: Buffer.from("<html><script>alert(1)</script></html>") },
      { name: "drawing.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>') },
      { name: "shell.php", mimeType: "image/png", buffer: Buffer.from("<?php system($_GET['c']); ?>") },
      { name: "program.exe", mimeType: "image/png", buffer: Buffer.from("MZ\x90\x00\x03") },
    ];
    for (const file of hostile) {
      await page.getByTestId("media-input").setInputFiles(file);
      await expect(page.getByText("Upload a PNG, JPEG, GIF or WebP image."), file.name).toBeVisible();
      await page.reload();
      await page.waitForFunction(() => Object.keys(document.querySelector('[data-testid="media-input"]') ?? {}).some((key) => key.startsWith("__reactProps")));
      await expect(page.locator("main"), file.name).not.toContainText(file.name);
    }
    // A real picture with a hostile name and a script after its end is stored under a name of Auvyra's own, and served as a picture.
    await page.getByTestId("media-input").setInputFiles({ name: '"><img src=x onerror=alert(1)>.png', mimeType: "text/html", buffer: Buffer.concat([png, Buffer.from("<script>alert(1)</script>")]) });
    const picture = page.locator("main img").first();
    await expect(picture).toBeVisible();
    const source = new URL((await picture.getAttribute("src"))!, BASE_URL).pathname;
    expect(source).toMatch(/^\/media\/[A-Za-z0-9-]+(\.png)?$/);
    const served = await page.request.get(source);
    expect(served.headers()["content-type"]).toBe("image/png");
    expect(served.headers()["x-content-type-options"]).toBe("nosniff");
  });

  test("cannot swamp the station with an enormous request", async ({ request }) => {
    const huge = JSON.stringify({ name: "x", message: "y".repeat(3 * 1024 * 1024) });
    for (const address of ["/api/app/v1/shoutouts", "/api/app/v1/requests", "/api/views"]) {
      const started = Date.now();
      const response = await request.post(address, { data: huge, headers: { "Content-Type": "application/json" } });
      expect([400, 403, 404, 413, 429], `${address} answered ${response.status()}`).toContain(response.status());
      expect(Date.now() - started, address).toBeLessThan(5000);
    }
    expect((await request.get("/api/health")).status()).toBe(200);
  });
});

test.describe("a hostile site the owner imports from", () => {
  const check = async (address: string) => {
    await page.goto("/dashboard/import");
    await page.getByLabel("A WordPress site").check();
    await page.getByLabel("The site's address").fill(address);
    await page.getByRole("button", { name: "Check what's there" }).click();
  };

  test("cannot make the station fetch from addresses it must never reach", async () => {
    // The tests' station is allowed private networks, as one beside its AzuraCast is. These are refused even so.
    for (const address of ["http://169.254.169.254/latest/meta-data", "http://[fe80::1]/", "http://0.0.0.0/"]) {
      await check(address);
      await expect(page.locator("main").getByRole("alert"), address).toContainText(/won't connect to that address|couldn't be reached/);
    }
    for (const address of ["file:///etc/passwd", "javascript:alert(1)", "ftp://example.com", "http://user:secret@127.0.0.1:4010/hostile"]) {
      await check(address);
      await expect(page.locator("main").getByRole("alert"), address).toBeVisible();
      await expect(page.getByRole("group", { name: "Choose what to import" })).toHaveCount(0);
    }
  });

  test("cannot plant a script, a fake picture or a reach into the server through what it sends", async () => {
    const fired: string[] = [];
    page.on("dialog", (dialog) => {
      fired.push(dialog.message());
      void dialog.dismiss();
    });
    await check(`${AZURACAST_URL}/hostile`);
    await expect(page.getByRole("group", { name: "Choose what to import" })).toContainText("1 news story");
    // What it found is shown as text, even here.
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    await page.getByRole("button", { name: "Import", exact: true }).click();
    const done = page.getByRole("status").filter({ hasText: "1 news story" });
    await expect(done).toBeVisible();
    // The "picture" that was a web page, the one on a forbidden address and the one that redirects to it: none are kept.
    await expect(done).toContainText("3 pictures couldn't be copied");
    await expect(done).not.toContainText("copied to your Media Library");

    // Everywhere the imported words now show: the public site first, then the staff pages.
    for (const address of ["/news", "/news/hostile-story", "/schedule", "/presenters", "/", "/dashboard/news", "/dashboard/presenters", "/dashboard/schedule", "/dashboard/media", "/dashboard"]) {
      const response = await page.goto(address);
      expect(response?.status(), address).toBeLessThan(400);
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss), address).toBeUndefined();
      expect(await page.locator("main iframe, a[href^='javascript'], [onerror], [onload], [onclick]").count(), address).toBe(0);
    }
    // The story's own address was made by Auvyra, not taken from the site's "../../hostile-story".
    await page.goto("/news/hostile-story");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hostile story");
    // Its category arrives as a tag, and is shown as the text it is.
    await expect(page.locator("main")).toContainText("<img src=x onerror=");
    await expect(page.locator("main")).toContainText("Body");
    expect(fired).toEqual([]);
    // Nothing from it is in the Media Library.
    await page.goto("/dashboard/media");
    await expect(page.locator("main")).not.toContainText("fake.png");
  });
});

test.describe("someone on the team with a low role", () => {
  test("a viewer cannot run owners' actions, even from a page opened while they were an owner", async () => {
    // Each page is opened as the owner, then the role is taken away before the button is pressed: the
    // server has to refuse the action itself, not just hide the page.
    await page.goto("/dashboard/import");
    await page.getByLabel("A WordPress site").check();
    await page.getByLabel("The site's address").fill(`${AZURACAST_URL}/oldsite`);
    await setOwnerRole("viewer");
    await page.getByRole("button", { name: "Check what's there" }).click();
    await expect(page.locator("main").getByRole("alert")).toContainText("Only the station's owner can import");
    await setOwnerRole("owner");

    await page.goto("/dashboard/presenters/new");
    await page.getByLabel("Name").fill("Planted Presenter");
    await setOwnerRole("viewer");
    await page.locator('input[type="file"]').setInputFiles({
      name: "p.png",
      mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"),
    });
    await expect(page.locator("main").getByRole("alert")).toContainText("do not have permission");
    await page.getByRole("button", { name: "Save presenter" }).click();
    await expect(page.locator("main")).toContainText("do not have permission");
    await setOwnerRole("owner");
    await page.goto("/dashboard/presenters");
    await expect(page.locator("main")).not.toContainText("Planted Presenter");

    await page.goto("/dashboard/system");
    await setOwnerRole("viewer");
    await page.getByRole("button", { name: "Hide the link" }).click();
    await expect(page.locator("main")).toContainText("Only the owner can change this");
    await setOwnerRole("owner");
    await page.goto("/dashboard");
    await expect(page.getByRole("link", { name: /Support Auvyra on Ko-fi/ }).first()).toBeVisible();
  });

  test("a viewer cannot open, read or change what owners can", async () => {
    await setOwnerRole("viewer");
    const ownersOnly = ["/dashboard/import", "/dashboard/settings", "/dashboard/integrations", "/dashboard/database", "/dashboard/users", "/dashboard/system", "/dashboard/updates", "/dashboard/support", "/dashboard/seasonal", "/dashboard/announcements", "/dashboard/notices", "/dashboard/live"];
    // The Media Library is the exception by design: a viewer may look, since the pictures are public, but not upload.
    expect(await (await page.request.get("/dashboard/media")).text()).not.toContain("data-testid=\"media-input\"");
    for (const address of ownersOnly) {
      const body = await (await page.request.get(address)).text();
      expect(body, address).toContain("do not have access");
      for (const secret of ["good-key", "Maintenance mode", "Make a backup every night"]) expect(body, address).not.toContain(secret);
    }
    expect((await page.request.get("/api/system/export")).status()).toBe(403);
    expect((await page.request.get("/api/system/export?scope=everything")).status()).toBe(403);
    expect((await page.request.get("/api/system/backups/auvyra-backup-x-20260101-000000.json")).status()).toBe(403);
    expect((await page.request.post("/api/system/import", { data: {} })).status()).toBe(403);
    expect((await page.request.post("/api/dashboard/live", { data: {} })).status()).toBe(409);
    expect((await page.request.get("/api/dashboard/subscribers")).status()).toBe(403);
    expect((await page.request.get("/api/dashboard/studio")).status()).toBe(403);
    const desk = await (await page.request.get("/desk")).text();
    expect(desk).toContain("This account cannot broadcast");
    await setOwnerRole("owner");
  });
});

test.describe("a session", () => {
  test("stops working the moment it is signed out, and a made-up one never works", async ({ browser, request }) => {
    const visitor = await browser.newContext({ baseURL: BASE_URL });
    const tab = await visitor.newPage();
    await tab.goto("/login");
    await tab.locator('[name="email"]').fill(EMAIL);
    await tab.locator('[name="password"]').fill(PASSWORD);
    await tab.getByRole("button", { name: "Sign in" }).click();
    await expect(tab).toHaveURL(/\/dashboard$/);
    const stolen = (await visitor.cookies()).find((cookie) => cookie.name === "auvyra_session")!.value;
    const withCookie = (value: string) => request.get("/dashboard", { maxRedirects: 0, headers: { Cookie: `auvyra_session=${value}` } });
    expect((await withCookie(stolen)).status()).toBe(200);

    await tab.getByRole("button", { name: "Account menu" }).click();
    await tab.getByText("Sign out").click();
    await expect(tab).toHaveURL(/\/login$/);
    // Someone who copied the cookie before the sign-out gets nothing from it now.
    expect([302, 303, 307]).toContain((await withCookie(stolen)).status());
    for (const forged of ["", "undefined", "a".repeat(64), `${stolen.slice(0, -1)}x`, "' OR '1'='1", '{"$ne":null}']) {
      expect([302, 303, 307], `forged cookie ${forged.slice(0, 12)}`).toContain((await withCookie(forged)).status());
    }
    await visitor.close();
  });

  test("locks out someone guessing passwords, and says the same thing whether or not the account exists", async ({ browser }) => {
    const visitor = await browser.newContext({ baseURL: BASE_URL });
    const tab = await visitor.newPage();
    await tab.goto("/login");
    const messages = new Set<string>();
    const attempt = async (email: string) => {
      await tab.locator('[name="email"]').fill(email);
      await tab.locator('[name="password"]').fill("not-the-password-123");
      await tab.getByRole("button", { name: "Sign in" }).click();
      const alert = tab.getByRole("alert").filter({ hasText: /./ }).first();
      await expect(alert).toBeVisible();
      return (await alert.innerText()).trim();
    };
    // A real account and one that does not exist get the same answer, so nobody can find out who works here.
    messages.add(await attempt(EMAIL));
    messages.add(await attempt("nobody-here@example.com"));
    expect([...messages]).toHaveLength(1);
    let locked = "";
    for (let tries = 0; tries < 15 && !/too many|wait|try again later/i.test(locked); tries += 1) locked = await attempt(EMAIL);
    expect(locked).toMatch(/too many|wait|try again later/i);
    await visitor.close();
  });
});

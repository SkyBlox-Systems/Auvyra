import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { addListenerSamples, addNewsCopies, addTrackPlays, clearTwoFactor, deleteNews, setAllPostImages, setNewsBody, setOwnerRole, setPresenterStatus } from "./database";
import { AZURACAST_URL, BASE_URL, ENCRYPTION_KEY, MAIL_API_PORT, MAIL_HOST, MAIL_PORT, SETUP_TOKEN, UPDATES_DIR } from "./environment";

const EMAIL = "owner@example.com";
const PASSWORD = "a-long-test-password";

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let page: Page;
const pageErrors: string[] = [];

/** Streamed content can land just after the load event, so wait for the skeleton to go. */
const canvas = () => page.frameLocator('iframe[title="Website preview"]');
const tool = (name: string) => page.getByRole("navigation", { name: "Builder tools" }).getByRole("button", { name });
const settings = () => page.getByRole("complementary", { name: "Settings" });
const onePixelPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

interface Mail {
  to: string;
  subject: string;
  from: string;
  listUnsubscribe: string;
  listUnsubscribePost: string;
  text: string;
  html: string;
}

const MAIL_API = `http://127.0.0.1:${MAIL_API_PORT}`;
const clearMail = () => fetch(MAIL_API, { method: "DELETE" });

/** Sending happens in the background, so this waits for the mail to arrive. */
async function mailTo(address: string, count = 1): Promise<Mail[]> {
  let received: Mail[] = [];
  await expect(async () => {
    const all = (await (await fetch(MAIL_API)).json()) as Mail[];
    received = all.filter((mail) => mail.to === address);
    expect(received.length).toBeGreaterThanOrEqual(count);
  }).toPass({ timeout: 30_000 });
  return received;
}

/** The link in the plain text version, which has no HTML escaping to undo. */
function linkIn(mail: Mail, path: string): string {
  const link = new RegExp(`https?://\\S+${path}\\S*`).exec(mail.text)?.[0];
  expect(link, `link to ${path}`).toBeTruthy();
  return link!;
}

/** Waits for the autosave first, so nothing arrives after publishing. */
async function publish() {
  await expect(page.getByRole("status")).toHaveText("Draft saved");
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("status")).toHaveText("Published");
}

async function settledMain(target: Page = page) {
  await target.waitForFunction(() => !document.querySelector("[aria-busy=true]"));
  return target.locator("main");
}

/** Returns a description of the overflow on a page, naming the element that causes it. */
async function findHorizontalOverflow(target: Page, path: string): Promise<string | null> {
  await target.goto(path);
  await target.waitForTimeout(400);
  const culprit = await target.evaluate(() => {
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= width) return null;
    const widest = [...document.querySelectorAll("body *")]
      .filter((element) => element.getBoundingClientRect().right > width + 1)
      .at(-1);
    return `${widest?.tagName} ${widest?.getAttribute("class")?.slice(0, 70)}`;
  });
  return culprit && `${path}: ${culprit}`;
}

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  context = await browser.newContext();
  page = await context.newPage();
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    // The player checks each stream for CORS headers, and browsers always log a stream without them.
    if (message.type() === "error" && !/Failed to load resource|blocked by CORS policy/.test(message.text())) pageErrors.push(message.text());
  });
  // Like a container healthcheck: the first request to the server is a route handler.
  expect((await page.request.get("/api/health")).status()).toBe(200);
});

test.afterAll(async () => {
  await context.close();
});

test.describe("setup wizard", () => {
  test("a new installation sends every visitor to setup", async () => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/setup$/);
    await page.goto("/login");
    await expect(page).toHaveURL(/\/setup$/);
  });

  test("anonymous requests cannot reach the dashboard or its API", async () => {
    await page.goto("/dashboard/integrations");
    await expect(page).toHaveURL(/\/(login|setup)/);
    expect((await page.request.get("/api/dashboard/now-playing")).status()).toBe(401);
  });

  test("rejects a wrong token, then checks the system and database", async () => {
    await page.goto("/setup");
    await page.locator('input[type="password"]').fill("wrong-token-wrong-token-wrong");
    await page.getByRole("button", { name: "Begin" }).click();
    await expect(page.getByText("That setup token is not correct.")).toBeVisible();

    await page.locator('input[type="password"]').fill(SETUP_TOKEN);
    await page.getByRole("button", { name: "Begin" }).click();
    await expect(page.getByRole("heading", { name: "System check" })).toBeVisible();
    await expect(page.locator("main")).toContainText("Secret encryption");

    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "Database" })).toBeVisible();
    await expect(page.locator("main")).toContainText("Read and write");
    expect(await page.content()).not.toMatch(/mongodb:\/\/|postgresql:\/\//);
  });

  test("creates the owner, and a refresh resumes where it left off", async () => {
    await page.getByRole("button", { name: "Continue" }).click();
    await page.locator('[name="name"]').fill("Test Owner");
    await page.locator('[name="email"]').fill(EMAIL);
    await page.locator('[name="password"]').fill(PASSWORD);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.locator('[name="stationName"]').fill("Night Harbor FM");
    await expect(page.locator('[name="timezone"]')).toHaveValue("Europe/London");
    await page.getByRole("button", { name: "Create account and station" }).click();
    await expect(page.getByRole("heading", { name: "Connect AzuraCast" })).toBeVisible();

    const cookie = (await context.cookies()).find((item) => item.name === "auvyra_session");
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax" });

    await page.reload();
    await expect(page.getByRole("heading", { name: "Connect AzuraCast" })).toBeVisible();
  });

  test("connects AzuraCast and finishes", async () => {
    await page.locator("#baseUrl").fill(AZURACAST_URL);
    await page.locator("#apiKey").fill("good-key");
    await page.getByRole("button", { name: "Test connection" }).click();
    await expect(page.getByRole("heading", { name: "Select your station" })).toBeVisible();
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.getByRole("heading", { name: "Choose your look" })).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("AzuraCast connected")).toBeVisible();
    await page.getByRole("button", { name: "Go to the dashboard" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText("Paper Satellites")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Setup is not finished")).toHaveCount(0);

    await page.goto("/setup");
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});

test.describe("content", () => {
  let articleUrl: string;

  test("writes rich text that survives a reload", async () => {
    await page.goto("/dashboard/articles");
    await expect(await settledMain()).toContainText("No articles yet");
    await page.getByRole("link", { name: "New article" }).click();
    await page.locator(".tiptap").waitFor();
    await page.locator('input[maxlength="200"]').fill("Summer Sessions Lineup");
    await expect(page.locator('input[required]:not([maxlength])')).toHaveValue("summer-sessions-lineup");

    await page.locator(".tiptap").click();
    await page.keyboard.type("The lineup is here.");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Heading", exact: true }).click();
    await page.keyboard.type("Friday");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Bold" }).click();
    await page.keyboard.type("Loud");

    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page).toHaveURL(/articles\/[0-9a-f-]{36}$/);
    articleUrl = page.url();

    await page.reload();
    await page.locator(".tiptap h2").waitFor();
    const html = await page.locator(".tiptap").innerHTML();
    expect(html).toContain("<h2>Friday</h2>");
    expect(html).toContain("<strong>Loud</strong>");
  });

  test("keeps drafts off the public site until published", async () => {
    expect((await page.request.get("/articles/summer-sessions-lineup")).status()).toBe(404);
    await page.goto(`${articleUrl}/preview`);
    await expect(page.locator("article")).toContainText("The lineup is here.");

    await page.goto(articleUrl);
    await page.locator(".tiptap").waitFor();
    await page.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByText("Published.")).toBeVisible();
    expect((await page.request.get("/articles/summer-sessions-lineup")).status()).toBe(200);
  });

  test("filters and searches the list", async () => {
    await page.goto("/dashboard/articles?status=draft");
    await expect(await settledMain()).not.toContainText("Summer Sessions Lineup");
    await page.goto("/dashboard/articles?q=SUMMER");
    await expect(await settledMain()).toContainText("Summer Sessions Lineup");
    await page.goto("/dashboard/articles?q=nothing-like-this");
    await expect(await settledMain()).toContainText("Nothing matches");
  });

  test("reports a duplicate address on the field", async () => {
    await page.goto("/dashboard/articles/new");
    await page.locator(".tiptap").waitFor();
    await page.locator('input[maxlength="200"]').fill("Summer Sessions Lineup");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Another item already uses this address.")).toBeVisible();
  });

  test("keeps scheduled items hidden, and deletes in two steps", async () => {
    await page.goto("/dashboard/news/new");
    await page.locator(".tiptap").waitFor();
    await page.locator('input[maxlength="200"]').fill("Studio Move");
    await page.locator('input[type="datetime-local"]').fill("2035-01-01T09:00");
    await page.getByRole("button", { name: "Publish" }).click();
    await expect(page).toHaveURL(/news\/[0-9a-f-]{36}$/);

    expect((await page.request.get("/news/studio-move")).status()).toBe(404);
    await page.goto("/dashboard/news");
    await expect(await settledMain()).toContainText("Scheduled");

    await page.getByRole("link", { name: /Studio Move/ }).click();
    await page.locator(".tiptap").waitFor();
    await expect(page.locator('input[type="datetime-local"]')).toHaveValue("2035-01-01T09:00");
    await page.getByRole("button", { name: "Delete news post" }).click();
    await page.getByRole("button", { name: "Yes, delete" }).click();
    await expect(page).toHaveURL(/\/dashboard\/news$/);
    await expect(await settledMain()).not.toContainText("Studio Move");
  });

  test("publishes news", async () => {
    await page.goto("/dashboard/news/new");
    await page.locator(".tiptap").waitFor();
    await page.locator('input[maxlength="200"]').fill("New Transmitter Online");
    await page.locator(".tiptap").click();
    await page.keyboard.type("Louder and clearer.");
    await page.getByRole("button", { name: "Publish" }).click();
    await expect(page).toHaveURL(/news\/[0-9a-f-]{36}$/);
  });
});

test.describe("radio", () => {
  test("creates a presenter", async () => {
    await page.goto("/dashboard/presenters/new");
    await page.getByLabel("Name").fill("Ana Reyes");
    await page.getByLabel("Biography").fill("Late-night selector.");
    await page.getByRole("button", { name: "Add link" }).click();
    await page.getByLabel("Link 1 URL").fill("https://example.com/ana");
    // A picture from the computer, shown round as on the website.
    await page.locator('input[type="file"]').setInputFiles({
      name: "ana.png",
      mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"),
    });
    await expect(page.getByAltText("The current photo")).toHaveAttribute("src", /\/media\//);
    // The pretend AzuraCast always has "DJ Mock" live.
    await page.getByLabel("Goes live in AzuraCast as").fill("DJ Mock");
    await page.getByRole("button", { name: "Save presenter" }).click();
    await expect(page).toHaveURL(/\/dashboard\/presenters$/);
    await expect(await settledMain()).toContainText("Ana Reyes");

    // While DJ Mock is live, the website shows Ana's name and picture, linked to her page.
    await page.goto("/");
    const host = page.locator(".deck-host");
    await expect(host).toContainText("Live now");
    await expect(host.getByRole("link", { name: "Ana Reyes" })).toHaveAttribute("href", "/presenters/ana-reyes");
    await expect(host.locator("img")).toHaveAttribute("src", /\/media\//);

    // One DJ name can't show two people.
    await page.goto("/dashboard/presenters/new");
    await page.getByLabel("Name").fill("Someone Else");
    await page.getByLabel("Goes live in AzuraCast as").fill("dj mock");
    await page.getByRole("button", { name: "Save presenter" }).click();
    await expect(page.getByText("DJ Mock is already linked to Ana Reyes")).toBeVisible();
  });

  test("schedules a recurring overnight show with an exception", async () => {
    await page.goto("/dashboard/schedule/new");
    await page.getByLabel("Show name").fill("Late Transit");
    await page.locator("label", { hasText: "Ana Reyes" }).click();
    await page.getByLabel("Date", { exact: true }).fill("2026-01-05");
    await page.getByLabel("Start time").fill("23:00");
    await page.getByLabel("Length in minutes").fill("120");
    await page.getByRole("button", { name: "Save show" }).click();
    await expect(page.getByText("Choose at least one day")).toBeVisible();

    for (const day of ["Mon", "Wed", "Fri"]) await page.locator("fieldset").getByText(day, { exact: true }).click();
    await page.getByRole("button", { name: "Add exception" }).click();
    await page.getByLabel("Date", { exact: true }).nth(1).fill("2026-11-04");
    await page.getByRole("button", { name: "Save show" }).click();
    await expect(page).toHaveURL(/\/dashboard\/schedule$/);

    await page.goto("/dashboard/schedule?week=2026-11-02");
    await settledMain();
    await expect(page.locator('[data-day="2026-11-02"]')).toContainText("Late Transit");
    await expect(page.locator('[data-day="2026-11-03"]')).toContainText("Late Transit");
    await expect(page.locator('[data-day="2026-11-04"]')).not.toContainText("23:00");
    await expect(page.locator('[data-day="2026-11-06"]')).toContainText("Late Transit");
  });

  test("protects a presenter who still has shows", async () => {
    await page.goto("/dashboard/presenters");
    await page.getByRole("link", { name: /Ana Reyes/ }).click();
    await expect(page.getByRole("link", { name: "Late Transit" })).toBeVisible();
    await page.getByRole("button", { name: "Delete presenter" }).click();
    await page.getByRole("button", { name: "Yes, delete" }).click();
    await expect(page.getByText("Remove Ana Reyes from their shows first")).toBeVisible();
  });

  test("shows live station pages", async () => {
    await page.goto("/dashboard/now-playing");
    await expect(page.getByText("Paper Satellites")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Next In Line")).toBeVisible();

    await page.goto("/dashboard/recently-played");
    await expect(await settledMain()).toContainText("Earlier Track");
    await page.getByLabel("Search recently played").fill("zzzz");
    await expect(page.locator("main")).toContainText("No tracks match");

    await page.goto("/dashboard/station");
    await expect(page.getByText("Paper Satellites")).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("main")).toContainText("Preferred");
  });

  test("saves station settings", async () => {
    await page.goto("/dashboard/settings");
    await page.getByLabel("Station name").fill("Night Harbor Radio");
    await page.getByLabel("Description").fill("Music after dark.");
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Station settings saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Station name")).toHaveValue("Night Harbor Radio");
  });
});

test.describe("public website", () => {
  test("serves the station at the root", async () => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Night Harbor Radio", level: 1 })).toBeVisible();
    await expect(page.locator("main")).toContainText("Music after dark.");
    await expect(page.locator("main")).toContainText("Paper Satellites");
    await expect(page.locator("main")).toContainText("New Transmitter Online");
    await expect(page.locator("main")).toContainText("Summer Sessions Lineup");
    await expect(page.locator("main")).toContainText("Ana Reyes");
    await expect(page).toHaveTitle("Night Harbor Radio");
  });

  test("lays the homepage out around the live deck", async () => {
    await page.goto("/");
    const main = page.locator("main");
    const left = await main.getByRole("heading", { name: "Latest news" }).boundingBox();
    const right = await main.getByRole("heading", { name: "Recently played" }).boundingBox();
    expect(right!.x).toBeGreaterThan(left!.x + 300);

    await expect(page.getByTestId("audio-bars").locator("span").first()).toHaveCSS("animation-name", "signal");

    const bar = page.getByRole("complementary", { name: "Live player" });
    await expect(bar).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(bar).toBeVisible();
    await page.goto("/news");
    await expect(bar).toBeVisible();
  });

  test("renders published news and articles for visitors", async () => {
    await page.goto("/news");
    await page.getByRole("link", { name: /New Transmitter Online/ }).click();
    await expect(page).toHaveURL(/\/news\/new-transmitter-online$/);
    await expect(page.locator("article")).toContainText("Louder and clearer.");

    await page.goto("/articles/summer-sessions-lineup");
    await expect(page.locator("article h2")).toHaveText("Friday");
    await expect(page.locator("article")).toContainText("Test Owner");
  });

  test("neutralizes unsafe content even if it reaches the database", async () => {
    await setNewsBody("new-transmitter-online", '<p>Safe</p><img src="x" onerror="window.__xss=1"><script>window.__xss=2</script><a href="javascript:window.__xss=3">x</a>');
    await page.goto("/news/new-transmitter-online");
    await expect(page.locator("article")).toContainText("Safe");
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    const html = await page.locator("article").innerHTML();
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("javascript:");
    await setNewsBody("new-transmitter-online", "<p>Louder and clearer.</p>");
  });

  test("shows the schedule without any way to edit it", async () => {
    await page.goto("/schedule?week=2026-11-02");
    await expect(page.locator('[data-day="2026-11-02"]')).toContainText("Late Transit");
    await expect(page.locator('a[href*="/dashboard"]')).toHaveCount(0);
  });

  test("shows presenter profiles and hides inactive presenters", async () => {
    await page.goto("/presenters/ana-reyes");
    await expect(page.locator("main")).toContainText("Late-night selector.");
    await expect(page.locator("main")).toContainText("Late Transit");

    await setPresenterStatus("ana-reyes", "inactive");
    expect((await page.request.get("/presenters/ana-reyes")).status()).toBe(404);
    await page.goto("/presenters");
    await expect(page.locator("main")).not.toContainText("Ana Reyes");
    await setPresenterStatus("ana-reyes", "active");
  });

  test("shows recent tracks without internal playlist names", async () => {
    await page.goto("/recently-played");
    await expect(page.locator("main")).toContainText("Earlier Track");
    expect(await page.content()).not.toContain("Secret Rotation");
  });

  test("pages through older news, and suggests more to read", async () => {
    await addNewsCopies("new-transmitter-online", 13);
    await page.goto("/news");
    await page.getByRole("link", { name: "Next" }).click();
    await expect(page).toHaveURL(/\/news\?page=2$/);
    await expect(page.getByRole("navigation", { name: "Pagination" })).toContainText("Page 2 of 2");

    await page.goto("/news/new-transmitter-online");
    await expect(page.getByRole("heading", { name: "Keep reading" })).toBeVisible();
    await expect(page.locator("article")).toContainText("min read");
    await page.getByRole("link", { name: "All news" }).click();
    await expect(page).toHaveURL(/\/news$/);
  });

  test("describes the station to search engines without breaking out of the script", async () => {
    await page.goto("/");
    const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!) as { "@type": string; name: string };
    expect(data).toMatchObject({ "@type": "RadioStation", name: "Night Harbor Radio" });
  });

  test("gives the public API nothing it should not have", async () => {
    const response = await page.request.get("/api/public/player");
    const text = await response.text();
    expect(response.status()).toBe(200);
    expect(text).not.toContain("good-key");
    expect(text).not.toContain("/api/");
    expect(JSON.parse(text)).toMatchObject({ state: "ok", listeners: null });
  });

  test("gives the mobile app the station, its stream, schedule and news, and nothing more", async ({ request }) => {
    const get = async (path: string) => {
      const response = await request.get(`/api/app/v1/${path}`);
      expect(response.status(), path).toBe(200);
      expect(response.headers()["x-auvyra-api"]).toBe("1");
      const text = await response.text();
      for (const secret of ["good-key", ENCRYPTION_KEY, SETUP_TOKEN, PASSWORD, EMAIL, "/api/station"]) expect(text, path).not.toContain(secret);
      return JSON.parse(text);
    };
    expect(await get("station")).toMatchObject({ auvyra: { api: 1 }, name: "Night Harbor Radio", url: BASE_URL, timezone: "Europe/London", maintenance: null });
    const live = await get("now-playing");
    expect(live).toMatchObject({ state: "ok", listeners: null });
    expect(live.streams[0].url).toMatch(/^https?:\/\//);
    const schedule = await get("schedule");
    expect(schedule.upcoming.length + (schedule.current ? 1 : 0)).toBeGreaterThan(0);
    const news = await get("news");
    expect(news.items).toContainEqual(expect.objectContaining({ title: "New Transmitter Online", url: `${BASE_URL}/news/new-transmitter-online` }));
    expect(news.items[0].summary).not.toMatch(/<[a-z]/i);
    // The story itself, as blocks the app draws: words only, no HTML.
    const story = news.items.find((item: { title: string }) => item.title === "New Transmitter Online");
    expect(story.blocks.length).toBeGreaterThan(0);
    expect(story.blocks.every((block: { type: string }) => ["heading", "paragraph", "quote", "list", "image", "code", "rule"].includes(block.type))).toBe(true);
    expect(JSON.stringify(story.blocks)).not.toMatch(/<[a-z]/i);

    // Shoutouts go to the team like the website's form; requests need the feature on.
    const shoutout = await request.post("/api/app/v1/shoutouts", { data: { name: "App Listener", message: "Hello from the app" } });
    expect(shoutout.status()).toBe(200);
    expect(await shoutout.json()).toMatchObject({ ok: true });
    expect((await request.post("/api/app/v1/shoutouts", { data: { name: "App Listener", message: "x" } })).status()).toBe(400);

    // It reached the team. Deleted again, so later tests see only their own shoutouts.
    await page.goto("/dashboard/shoutouts");
    const fromApp = (await settledMain()).locator("div").filter({ hasText: "Hello from the app" }).filter({ has: page.getByRole("button", { name: "Delete" }) }).last();
    await fromApp.getByRole("button", { name: "Delete" }).click();
    await fromApp.getByRole("button", { name: "Delete this?" }).click();
    await expect(page.locator("main")).not.toContainText("Hello from the app");
  });

  test("answers 404 for unknown paths, with the station's own page", async () => {
    const response = await page.goto("/does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(page.getByText("We could not find that page.")).toBeVisible();
    expect((await page.request.get("/a/b/c")).status()).toBe(404);
  });

  test("publishes sitemap and robots without drafts", async () => {
    const sitemap = await (await page.request.get("/sitemap.xml")).text();
    expect(sitemap).toContain("/news/new-transmitter-online");
    expect(sitemap).toContain("/presenters/ana-reyes");
    expect(sitemap).not.toContain("studio-move");
    expect(await (await page.request.get("/robots.txt")).text()).toContain("Disallow: /dashboard");
  });
});

test.describe("live player", () => {
  const audio = () => page.getByTestId("station-audio");
  const currentTime = () => audio().evaluate((element: HTMLAudioElement) => element.currentTime);

  test("works the player with the keyboard alone, and passes an accessibility check", async () => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Listen live" }).first()).toBeVisible();
    // Tab from the top of the page to the player's main button, as a keyboard user would.
    const focusedName = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent?.trim() ?? "");
    let found = false;
    for (let step = 0; step < 40 && !found; step += 1) {
      await page.keyboard.press("Tab");
      found = (await focusedName()) === "Listen live" && (await page.evaluate(() => document.activeElement?.tagName)) === "BUTTON";
    }
    expect(found, "the Listen live button can be reached with Tab").toBe(true);
    // The focus outline shows.
    expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).not.toBe("none");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Stop listening" }).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Stop listening" }).first()).toBeFocused();
    // Screen readers are told when it starts and stops, in a region that speaks politely.
    const announcer = page.locator("[data-player-announcer]");
    await expect(announcer).toHaveAttribute("aria-live", "polite");
    await expect(announcer).toHaveText("Playing Night Harbor Radio live", { timeout: 15_000 });
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Listen live" }).first()).toBeVisible();
    await expect(announcer).toHaveText("Stopped");

    // The volume slider moves with the arrow keys.
    const volume = page.getByRole("slider", { name: "Volume" }).first();
    await volume.focus();
    const before = Number(await volume.inputValue());
    await page.keyboard.press("ArrowLeft");
    expect(Number(await volume.inputValue())).toBeLessThan(before);
    // It's read as a percentage, not a fraction.
    await expect(volume).toHaveAttribute("aria-valuetext", /^\d+%$/);

    // Every control has a name, and nothing on these pages breaks the WCAG A or AA rules axe can check.
    for (const path of ["/", "/listen", "/news", "/schedule"]) {
      await page.goto(path);
      await page.addScriptTag({ path: createRequire(import.meta.url).resolve("axe-core/axe.min.js") });
      const violations = await page.evaluate(async () => {
        const result = await (window as unknown as { axe: { run: (context: unknown, options: unknown) => Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }> } }).axe.run(document, {
          runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
        });
        return result.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
      });
      expect(violations, path).toEqual([]);
    }
  });

  test("plays the stream, not the metadata endpoint", async () => {
    await page.goto("/listen");
    // The label browser extensions read: an Auvyra page, what's on, and whether it's playing.
    await expect(page.locator('meta[name="generator"]')).toHaveAttribute("content", "Auvyra");
    const label = page.locator("[data-auvyra-player]");
    await expect(label).toHaveAttribute("data-state", "stopped");
    await expect(label).toHaveAttribute("data-title", "Paper Satellites");
    await expect(label).toHaveAttribute("data-station", "Night Harbor Radio");
    await page.getByRole("button", { name: "Listen live" }).first().click();
    await expect(page.getByRole("button", { name: "Stop listening" }).first()).toBeVisible({ timeout: 15_000 });
    await expect.poll(currentTime, { timeout: 15_000 }).toBeGreaterThan(0);
    expect(await audio().getAttribute("src")).toContain("/listen/hq.wav");
    await expect(label).toHaveAttribute("data-state", "playing");
  });

  test("moves the bars with the music", async () => {
    const bars = page.getByTestId("audio-bars");
    await expect(bars).toHaveAttribute("data-mode", "live");
    const heights = () => bars.locator("span").evaluateAll((items) => items.map((item) => new DOMMatrix(getComputedStyle(item).transform).d));
    // The test stream is a 440 Hz tone, so one part of the spectrum stands far above the rest.
    await expect.poll(async () => Math.max(...(await heights())), { timeout: 10_000 }).toBeGreaterThan(0.5);
    expect(Math.min(...(await heights()))).toBeLessThan(0.1);
  });

  test("keeps playing, without live bars, when a stream cannot be read", async () => {
    // Passes the CORS check, then fails to play, so the player moves to the backup after analysing has begun.
    await page.route("**/listen/hq.wav", (route) => route.fulfill({ status: 200, contentType: "audio/wav", headers: { "Access-Control-Allow-Origin": "*" }, body: "not audio" }));
    await page.goto("/listen");
    await page.getByRole("button", { name: "Listen live" }).first().click();
    await expect.poll(() => audio().getAttribute("src"), { timeout: 15_000 }).toContain("/listen/no-cors.wav");
    expect(await audio().getAttribute("crossorigin")).toBeNull();
    await expect.poll(currentTime, { timeout: 15_000 }).toBeGreaterThan(0);
    await expect(page.getByTestId("audio-bars")).toHaveAttribute("data-mode", "looping");
    await page.getByRole("button", { name: "Stop listening" }).first().click();
    await page.unroute("**/listen/hq.wav");

    await page.goto("/listen");
    await page.getByRole("button", { name: "Listen live" }).first().click();
    await expect(page.getByTestId("audio-bars")).toHaveAttribute("data-mode", "live", { timeout: 15_000 });
  });

  test("keeps playing across internal navigation", async () => {
    await page.evaluate(() => {
      (window as unknown as { __sameDocument: boolean }).__sameDocument = true;
    });
    const before = await currentTime();

    await page.getByRole("banner").getByRole("link", { name: "News", exact: true }).click();
    await expect(page).toHaveURL(/\/news$/);
    await page.getByRole("banner").getByRole("link", { name: "Schedule", exact: true }).click();
    await expect(page).toHaveURL(/\/schedule$/);

    expect(await page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument)).toBe(true);
    await expect.poll(currentTime, { timeout: 10_000 }).toBeGreaterThan(before);
    expect(await audio().evaluate((element: HTMLAudioElement) => element.paused)).toBe(false);
  });

  test("disconnects when stopped, and remembers the volume", async () => {
    await page.getByRole("button", { name: "Stop listening" }).first().click();
    await expect(page.getByRole("button", { name: "Listen live" }).first()).toBeVisible();
    expect(await audio().getAttribute("src")).toBeNull();

    await page.getByLabel("Volume").first().fill("0.3");
    await page.reload();
    await expect(page.getByLabel("Volume").first()).toHaveValue("0.3");
  });

  test("falls back when the preferred stream is dead", async () => {
    await page.goto("/dashboard/integrations");
    await page.locator("#baseUrl").fill(AZURACAST_URL);
    await page.getByRole("button", { name: "Test connection" }).click();
    await page.locator("#stream").selectOption({ label: "Custom URL…" });
    await page.getByLabel("Custom stream URL").fill(`${AZURACAST_URL}/listen/broken.wav`);
    await page.getByRole("button", { name: "Save connection" }).click();
    await expect(page.getByText("AzuraCast connected.")).toBeVisible();

    await page.goto("/listen");
    await page.getByRole("button", { name: "Listen live" }).first().click();
    await expect(page.getByRole("button", { name: "Stop listening" }).first()).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => audio().getAttribute("src"), { timeout: 15_000 }).toContain("/listen/hq.wav");
    await page.getByRole("button", { name: "Stop listening" }).first().click();

    await page.goto("/dashboard/integrations");
    await page.locator("#baseUrl").fill(AZURACAST_URL);
    await page.getByRole("button", { name: "Test connection" }).click();
    await page.locator("#stream").selectOption({ index: 0 });
    await page.getByRole("button", { name: "Save connection" }).click();
    await expect(page.getByText("AzuraCast connected.")).toBeVisible();
  });

  test("reconnects by itself when the stream drops", async () => {
    const opened = async () => ((await (await page.request.get("http://127.0.0.1:4010/__streams")).json()) as { opened: number }).opened;
    await page.goto("/listen");
    await page.getByRole("button", { name: "Listen live" }).first().click();
    await expect.poll(currentTime, { timeout: 15_000 }).toBeGreaterThan(0);

    const before = await opened();
    await page.request.get("http://127.0.0.1:4010/__drop");
    await expect.poll(opened, { timeout: 20_000 }).toBeGreaterThan(before);
    await expect(page.getByRole("button", { name: "Stop listening" }).first()).toBeVisible();
    await expect.poll(() => audio().evaluate((element: HTMLAudioElement) => !element.paused && element.readyState > 2), { timeout: 15_000 }).toBe(true);
    await expect(page.getByText("The stream could not be reached.")).toHaveCount(0);

    await page.getByRole("button", { name: "Stop listening" }).first().click();
    await expect(page.getByRole("button", { name: "Listen live" }).first()).toBeVisible();
  });
});

test.describe("customizing the website", () => {
  test("applies branding, and hides listener count until enabled", async () => {
    await page.goto("/builder");
    await tool("Theme").click();
    await page.getByLabel("Tagline").fill("Broadcasting from the harbor");
    await page.getByLabel("Primary color value").fill("#FF6B35");
    await page.getByLabel("Typography").selectOption("editorial");
    await tool("Page").click();
    await page.getByLabel("Show the listener count publicly").check();
    await tool("Header").click();
    await page.getByLabel("Show Powered by Auvyra in the footer").uncheck();
    await page.getByLabel("Footer text").fill("Licensed in the harbor district.");
    await publish();

    await page.goto("/");
    const primary = await page.evaluate(() => getComputedStyle(document.querySelector("main")!).getPropertyValue("--primary"));
    expect(primary.trim().toLowerCase()).toBe("#ff6b35");
    const heading = await page.locator("h1").evaluate((element) => getComputedStyle(element).fontFamily);
    expect(heading).toContain("Georgia");
    await expect(page.locator("main")).toContainText("Broadcasting from the harbor");
    await expect(page.locator("footer")).toContainText("Licensed in the harbor district.");
    await expect(page.locator("footer")).not.toContainText("Powered by");
    await expect(page.locator("main")).toContainText("342 listening now");
  });

  test("keeps the dashboard in Auvyra's own colors", async () => {
    await page.goto("/dashboard");
    const primary = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primary"));
    expect(primary.trim().toLowerCase()).toBe("#8b5cf6");
  });

  test("reorders and removes homepage sections", async () => {
    await page.goto("/builder");
    await tool("Layers").click();
    await page.getByLabel("Show Latest articles").uncheck();
    await page.getByRole("button", { name: "Move Latest news up" }).click();
    await page.getByRole("button", { name: "Move Latest news up" }).click();
    await publish();

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Articles", level: 2 })).toHaveCount(0);
    const headings = await page.locator("main h2").allTextContents();
    expect(headings.indexOf("Latest news")).toBeLessThan(headings.indexOf("Shows"));
  });

  test("edits the menu with dropdowns, and refuses unsafe links", async () => {
    await page.goto("/dashboard/navigation");
    await expect(page).toHaveURL(/\/builder\?tool=menu$/);
    await page.getByLabel("Link 1 label").fill("Tune In");
    await page.getByLabel("Link 2 address").fill("javascript:alert(1)");
    await expect(page.getByRole("status")).toContainText("Use a path such as /about");
    await expect(page.getByRole("complementary", { name: "Menu panel" }).getByText("Use a path such as /about")).toBeVisible();

    await page.getByLabel("Link 2 address").fill("/schedule");
    await page.getByRole("button", { name: "Add a dropdown link under link 3" }).click();
    await page.getByLabel("Link 3 dropdown 1 label").fill("Guest hosts");
    await page.getByLabel("Link 3 dropdown 1 address").fill("/contact");
    await publish();

    await page.goto("/");
    const header = page.getByRole("banner");
    await expect(header.getByRole("link", { name: "Tune In" })).toBeVisible();
    await header.getByRole("button", { name: "Presenters" }).click();
    await expect(page.getByRole("menuitem", { name: "Guest hosts" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Presenters" })).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("publishes custom pages into the menu", async () => {
    await page.goto("/dashboard/pages/new");
    await page.locator(".tiptap").waitFor();
    await page.locator('input[maxlength="200"]').fill("Contact");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("This address is used by a built-in page.")).toBeVisible();

    await page.locator('input[maxlength="200"]').fill("About Us");
    await page.locator('input[required]:not([maxlength])').fill("about");
    await page.locator(".tiptap").click();
    await page.keyboard.type("Founded on the pier.");
    await page.getByLabel("Show in the website menu").check();
    await page.getByRole("button", { name: "Publish" }).click();
    await expect(page).toHaveURL(/pages\/[0-9a-f-]{36}$/);

    await page.goto("/");
    await page.getByRole("banner").getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "About Us" }).click();
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.locator("article")).toContainText("Founded on the pier.");
  });
});

test.describe("contact form", () => {
  test("delivers a message to the dashboard", async () => {
    await page.goto("/contact");
    await page.getByLabel("Your name").fill("Sam Listener");
    await page.getByLabel("Email").fill("sam@example.com");
    await page.getByLabel("Message").fill("Please play more late-night jazz.");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText("Your message is on its way")).toBeVisible();

    await page.goto("/dashboard/contact");
    await expect(await settledMain()).toContainText("Please play more late-night jazz.");
    await page.getByRole("button", { name: "Mark as read" }).click();
    await expect(page.locator("main")).not.toContainText("late-night jazz", { timeout: 5000 });
    await page.goto("/dashboard/contact?status=read");
    await expect(await settledMain()).toContainText("late-night jazz");
    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Yes, delete" }).click();
    await expect(page.locator("main")).not.toContainText("late-night jazz");
  });

  test("silently drops a message from a bot", async () => {
    await page.goto("/contact");
    await page.getByLabel("Your name").fill("Spam Bot");
    await page.getByLabel("Email").fill("bot@example.com");
    await page.getByLabel("Message").fill("Buy my excellent products today.");
    await page.locator('[name="website"]').fill("https://spam.example");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText("Your message is on its way")).toBeVisible();

    await page.goto("/dashboard/contact");
    await expect(await settledMain()).not.toContainText("excellent products");
  });
});

test.describe("team and system", () => {
  let temporaryPassword = "";

  test("adds a user, who can then sign in with the temporary password", async ({ browser }) => {
    await page.goto("/dashboard/users");
    await page.getByLabel("Name").fill("Priya Editor");
    await page.getByLabel("Email").fill("priya@example.com");
    await page.getByLabel("New user role").selectOption("editor");
    await page.getByRole("button", { name: "Add user" }).click();
    temporaryPassword = (await page.getByTestId("temporary-password").textContent()) ?? "";
    expect(temporaryPassword.length).toBeGreaterThanOrEqual(12);

    const fresh = await browser.newContext({ baseURL: BASE_URL });
    const visitor = await fresh.newPage();
    await visitor.goto("/login");
    await visitor.locator('[name="email"]').fill("priya@example.com");
    await visitor.locator('[name="password"]').fill(temporaryPassword);
    await visitor.getByRole("button", { name: "Sign in" }).click();
    await expect(visitor).toHaveURL(/\/dashboard$/);
    await visitor.goto("/dashboard/users");
    await expect(await settledMain(visitor)).toContainText("do not have access");
    await fresh.close();
  });

  test("disabling someone ends their access", async () => {
    await page.goto("/dashboard/users");
    await expect(page.getByLabel("Role for Priya Editor")).toHaveValue("editor");
    await page.locator("li", { hasText: "Priya Editor" }).getByRole("button", { name: "Disable" }).click();
    await expect(page.locator("li", { hasText: "Priya Editor" }).getByText("Disabled")).toBeVisible();
    await expect(page.locator("li", { hasText: "Test Owner" }).getByRole("button", { name: "Disable" })).toHaveCount(0);
  });

  test("lists the team", async () => {
    await page.goto("/dashboard/team");
    await expect(await settledMain()).toContainText("Test Owner");
    await expect(page.locator("main")).not.toContainText("Priya Editor");
  });

  test("uploads an image, serves it publicly, and refuses a disguised file", async () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
    await page.goto("/dashboard/media");
    // A change event fired before hydration has no handler to reach.
    await page.waitForFunction(() => Object.keys(document.querySelector('[data-testid="media-input"]') ?? {}).some((key) => key.startsWith("__reactProps")));
    await page.getByTestId("media-input").setInputFiles({ name: "not-really.png", mimeType: "image/png", buffer: Buffer.from("<script>alert(1)</script>") });
    await expect(page.getByText("Upload a PNG, JPEG, GIF or WebP image.")).toBeVisible();

    await page.getByTestId("media-input").setInputFiles({ name: "studio.png", mimeType: "image/png", buffer: png });
    await expect(page.locator("main")).toContainText("studio.png");
    const source = await page.locator('main img[alt="studio.png"]').getAttribute("src");
    const served = await page.request.get(new URL(source!).pathname);
    expect(served.status()).toBe(200);
    expect(served.headers()["content-type"]).toBe("image/png");
    expect(served.headers()["x-content-type-options"]).toBe("nosniff");
    expect(Buffer.compare(await served.body(), png)).toBe(0);
    expect((await page.request.get("/media/00000000-0000-4000-8000-000000000999")).status()).toBe(404);
  });

  test("features posts with images in the homepage carousel", async () => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Featured" })).toHaveCount(0);

    await page.goto("/dashboard/media");
    await setAllPostImages((await page.locator('main img[alt="studio.png"]').getAttribute("src"))!);
    await page.goto("/");
    const featured = page.locator("section", { has: page.getByRole("heading", { name: "Featured" }) });
    await expect(featured.locator("img").first()).toBeVisible();
    const first = await featured.getByRole("link").textContent();
    await featured.getByRole("button", { name: /Show story 2 of/ }).click();
    await expect(featured.getByRole("link")).not.toHaveText(first!);
  });

  test("charts listener history and shows the real peak", async () => {
    await addListenerSamples([12, 40, 88, 25]);
    await page.goto("/dashboard/analytics");
    await expect(await settledMain()).toContainText("88");
    await expect(page.getByRole("img", { name: "Peak listeners over time" })).toBeVisible();
    await page.goto("/dashboard");
    await expect(await settledMain()).toContainText("In the last 24 hours");
  });

  test("gives presenters one screen for everything on air", async () => {
    await page.goto("/dashboard/studio");
    await expect(page.locator("main")).toContainText("Queued Song");
    await expect(page.locator("main")).toContainText("Requested Song");
    await expect(page.locator("main")).toContainText("Paper Satellites");
    await expect(page.locator("main")).toContainText("Next In Line");
    await expect(page.locator("main")).toContainText("342");
  });

  test("controls AzuraCast through the API key", async () => {
    await page.goto("/dashboard/autodj");
    await expect(await settledMain()).toContainText("AutoDJ running");
    await expect(page.locator("main")).toContainText("Queued Song");
    await page.getByRole("button", { name: "Skip this song" }).click();
    await page.locator("li", { hasText: "Queued Song" }).getByRole("button", { name: "Remove" }).click();
    await expect(page.locator("main")).toContainText("The queue is empty.");

    await page.goto("/dashboard/playlists");
    await expect(await settledMain()).toContainText("Daytime Rotation");
    await page.getByRole("button", { name: "Disable" }).click();
    await expect(page.getByRole("button", { name: "Enable" })).toBeVisible();

    await page.goto("/dashboard/requests");
    await expect(await settledMain()).toContainText("Requested Song");
    await page.getByRole("button", { name: "Remove" }).click();
    await expect(page.locator("main")).toContainText("No requests are waiting.");

    const actions = (await (await page.request.get("http://127.0.0.1:4010/__actions")).json()) as string[];
    expect(actions).toEqual(expect.arrayContaining(["POST /backend/skip", "DELETE /queue/5", "PUT /playlist/1/toggle", "DELETE /reports/requests/8"]));
  });

  test("runs recruitment from form to review", async () => {
    await page.goto("/apply");
    await expect(page.locator("main")).toContainText("not recruiting right now");

    await page.goto("/dashboard/applications/form");
    await page.getByLabel("DJ", { exact: true }).check();
    await page.getByLabel("Question 1", { exact: true }).fill("Why do you want to join?");
    await page.getByRole("button", { name: "Save form" }).click();
    await expect(page.getByText("Application form saved.")).toBeVisible();

    await page.goto("/");
    await page.getByRole("link", { name: "Apply now" }).click();
    // The homepage's shoutout form also has a "Your name" field.
    await expect(page).toHaveURL(/\/apply$/);
    await page.getByLabel("Your name").fill("Sam Applicant");
    await page.getByLabel("Email").fill("sam.applicant@example.com");
    await page.getByLabel("Why do you want to join?").fill("I love late-night radio.");
    await page.getByRole("button", { name: "Send application" }).click();
    await expect(page.getByText("Thanks for applying.")).toBeVisible();

    await page.goto("/dashboard/applications");
    await page.getByRole("link", { name: /Sam Applicant/ }).click();
    await expect(page.locator("main")).toContainText("I love late-night radio.");
    await page.getByLabel("Add an internal note").fill("Strong demo.");
    await page.getByRole("button", { name: "Add note" }).click();
    await expect(page.locator("main")).toContainText("Strong demo.");
    await Promise.all([
      page.waitForResponse((response) => response.request().postData()?.includes('"accepted"') ?? false),
      page.getByLabel("Status").selectOption("accepted"),
    ]);
    await page.goto("/dashboard/applications?status=accepted");
    await expect(await settledMain()).toContainText("Sam Applicant");
  });

  test("shows system details and maintenance", async () => {
    await page.goto("/dashboard/system");
    await expect(await settledMain()).toContainText("Activity history");
    await expect(page.locator("main")).toContainText("Node.js");
    expect(await page.content()).not.toMatch(/mongodb:\/\/|postgresql:\/\//);
    await page.getByRole("button", { name: "Sign out all other sessions" }).click();
    await page.getByRole("button", { name: "Sign out everyone else?" }).click();
    await expect(page.getByText(/Signed out \d+ other/)).toBeVisible();
  });
});

test.describe("system settings", () => {
  test("takes the site offline for visitors, but not for staff", async ({ browser }) => {
    await page.goto("/dashboard/system");
    await page.getByLabel("Take the public website offline").check();
    await page.getByLabel("Message for visitors").fill("Back after the upgrade.");
    await page.getByLabel("Let search engines list this website").uncheck();
    await page.getByRole("button", { name: "Save system settings" }).click();
    await expect(page.getByText("System settings saved.")).toBeVisible();

    await expect(page.getByRole("status").filter({ hasText: "On now" })).toBeVisible();

    const visitor = await browser.newContext({ baseURL: BASE_URL });
    const stranger = await visitor.newPage();
    await stranger.goto("/");
    await expect(stranger.locator("body")).toContainText("Back after the upgrade.");
    // The radio keeps playing while the website is closed, and search engines are told to stay away.
    await expect(stranger.getByRole("complementary", { name: "Live player" }).getByRole("button", { name: "Listen live" })).toBeVisible();
    await expect(stranger.locator('meta[name="robots"][content="noindex"]')).toHaveCount(1);
    expect(await (await stranger.request.get("/robots.txt")).text()).toContain("Disallow: /");
    expect((await stranger.request.get("/api/system/export", { maxRedirects: 0 })).status()).not.toBe(200);

    await page.goto("/");
    await expect(page.getByRole("banner")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Maintenance mode is on" })).toBeVisible();

    // An end time tells visitors when to come back, and a finished window opens the site again.
    // What a date and time picker shows, in the browser's own time zone, some hours from now.
    const hoursFromNow = (hours: number) =>
      page.evaluate((offset) => {
        const date = new Date(Date.now() + offset * 60 * 60 * 1000);
        return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
      }, hours);
    await page.goto("/dashboard/system");
    await page.getByLabel("Ends", { exact: true }).fill(await hoursFromNow(1));
    await page.getByLabel("Keep the radio playing for visitors").uncheck();
    await page.getByRole("button", { name: "Save system settings" }).click();
    await expect(page.getByText("System settings saved.")).toBeVisible();
    await stranger.reload();
    await expect(stranger.locator("body")).toContainText(/Back (today|on .+) at \d\d:\d\d\./);
    await expect(stranger.getByRole("complementary", { name: "Live player" })).toHaveCount(0);

    await page.getByLabel("Starts", { exact: true }).fill(await hoursFromNow(-2));
    await page.getByLabel("Ends", { exact: true }).fill(await hoursFromNow(-1));
    await page.getByRole("button", { name: "Save system settings" }).click();
    await expect(page.getByText("System settings saved.")).toBeVisible();
    // "Saved" is still on screen from the save before, so it proves nothing about this one: look until the site is back.
    await expect(async () => {
      await stranger.reload();
      await expect(stranger.getByRole("banner")).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    await visitor.close();

    await page.goto("/dashboard/system");
    await expect(page.getByRole("status").filter({ hasText: "Finished" })).toBeVisible();
    await page.getByLabel("Starts", { exact: true }).fill("");
    await page.getByLabel("Ends", { exact: true }).fill("");
    await page.getByLabel("Keep the radio playing for visitors").check();
    await page.getByLabel("Take the public website offline").uncheck();
    await page.getByLabel("Let search engines list this website").check();
    await page.getByRole("button", { name: "Save system settings" }).click();
    await expect(page.getByText("System settings saved.")).toBeVisible();
  });

  test("exports content without accounts or secrets, and checks its health", async () => {
    await page.goto("/dashboard/system");
    await expect(await settledMain()).toContainText("AzuraCast connected");
    // The kind of build, under the version: what build.json says, as testers get it.
    await expect(page.locator("main dl")).toContainText("Test build");
    const response = await page.request.get("/api/system/export");
    expect(response.status()).toBe(200);
    const text = await response.text();
    expect(JSON.parse(text)).toHaveProperty("tables.news");
    expect(text).toContain("New Transmitter Online");
    expect(text).not.toContain("good-key");
    expect(text).not.toContain("argon2");
  });

  test("sends Auvyra a support report only after showing it, without what was unticked", async ({ browser }) => {
    const SUPPORT = "http://127.0.0.1:4040";
    await fetch(`${SUPPORT}/last`, { method: "DELETE" });
    await page.goto("/dashboard");
    await page.getByRole("navigation").getByRole("link", { name: "Get help" }).first().click();
    await expect(page.getByRole("heading", { name: "Get help" })).toBeVisible();

    await page.getByLabel("What's wrong?").fill("The schedule shows every show an hour late.");
    await expect(page.getByLabel("Testing email")).toHaveValue(EMAIL);
    await page.getByLabel("Invite code").fill("WRNG-CODE");
    await page.getByRole("button", { name: "Next: see the report" }).click();
    const report = page.getByRole("region", { name: "What will be sent" });
    await expect(report).toContainText("Reachable now");
    await expect(report).toContainText("API key stored");
    await expect(report).toContainText("Accepted");
    expect(await (await fetch(`${SUPPORT}/last`)).json(), "nothing is sent before Send").toBeNull();

    await report.getByRole("checkbox", { name: "Include Team" }).uncheck();
    await page.getByRole("button", { name: "Send to the Auvyra team" }).click();
    await expect(page.getByText("That email and invite code don't match a private tester.")).toBeVisible();

    await page.getByLabel("Invite code").fill("TEST-2345");
    await page.getByRole("button", { name: "Send to the Auvyra team" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Your reference is SUP-TEST-2345" })).toBeVisible();

    // The report is now a conversation, followed and answered on this page.
    const thread = page.getByLabel("Conversation about SUP-TEST-2345");
    await expect(thread).toContainText("The schedule shows every show an hour late.");
    await expect(thread).toContainText("No reply yet");
    await fetch(`${SUPPORT}/__team-reply`, { method: "POST", body: JSON.stringify({ text: "Which time zone is the station set to?" }) });
    await page.reload();
    await expect(page.getByLabel("Conversation about SUP-TEST-2345")).toContainText("Which time zone is the station set to?");
    await expect(page.getByLabel("Conversation about SUP-TEST-2345")).toContainText("Richard");
    await page.getByLabel("Reply about SUP-TEST-2345").fill("Europe/London, under Station Settings.");
    await page.getByRole("button", { name: "Send reply" }).click();
    await expect(page.getByLabel("Conversation about SUP-TEST-2345")).toContainText("Europe/London, under Station Settings.");
    await expect(page.getByLabel("Reply about SUP-TEST-2345")).toHaveValue("");
    // The team closes it in Chatwoot: a resolved conversation no longer shows on Get help.
    await fetch(`${SUPPORT}/__team-resolve`, { method: "POST" });
    await page.reload();
    await expect(page.getByRole("heading", { name: "Get help" })).toBeVisible();
    await expect(page.getByLabel("Conversation about SUP-TEST-2345")).toHaveCount(0);
    await expect(page.getByText("Your conversations with the Auvyra team")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "our help articles" })).toHaveAttribute("href", "https://support.skybloxsystems.co.uk");

    const { body, userAgent } = (await (await fetch(`${SUPPORT}/last`)).json()) as {
      body: Record<string, unknown> & { sections: { title: string }[]; debug: { url: string; code: string } };
      userAgent: string;
    };
    expect(userAgent).toMatch(/^Auvyra\//);
    expect(body).toMatchObject({ contact: { email: EMAIL }, message: "The schedule shows every show an hour late.", station: { url: BASE_URL } });
    expect(body.sections.map((section) => section.title)).toEqual(["Auvyra", "Database", "AzuraCast", "Website", "Email"]);
    const sent = JSON.stringify(body);
    for (const secret of ["good-key", ENCRYPTION_KEY, SETUP_TOKEN, PASSWORD]) expect(sent).not.toContain(secret);

    // The access code opens a read-only debug page, for the Auvyra team, until the station ends it.
    expect(body.debug).toMatchObject({ url: `${BASE_URL}/support-debug`, code: expect.stringMatching(/^AUV(-[A-Z2-9]{4}){6}$/) });
    const team = await browser.newContext({ baseURL: BASE_URL });
    const auvyra = await team.newPage();
    await auvyra.goto("/support-debug");
    await auvyra.getByLabel("Access code").fill("AUV-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA");
    await auvyra.getByRole("button", { name: "Open the debug page" }).click();
    await expect(auvyra.getByText("That code doesn't open this station's debug page.")).toBeVisible();
    // As the website's admin page opens it: in a new tab.
    await auvyra.close();
    const opened = await team.newPage();
    await opened.goto(`/support-debug#${body.debug.code}`);
    await expect(opened.locator("main")).toContainText("Activity history");
    await expect(opened).toHaveURL(/\/support-debug$/);
    await expect(opened.locator("main")).toContainText("Night Harbor FM");
    await expect(opened.locator("main")).toContainText("Access for SUP-TEST-2345 ends");
    const shown = await opened.content();
    for (const secret of ["good-key", ENCRYPTION_KEY, SETUP_TOKEN, PASSWORD]) expect(shown).not.toContain(secret);

    await page.goto("/dashboard/support");
    await expect(page.getByRole("status").filter({ hasText: "The Auvyra team can open this station's debug page for SUP-TEST-2345" })).toBeVisible();
    await page.getByRole("button", { name: "End access now" }).click();
    await page.getByRole("button", { name: "End their access now?" }).click();
    // The card goes, with its button, once access has ended.
    await expect(page.getByRole("status").filter({ hasText: "The Auvyra team can open this station's debug page" })).toHaveCount(0);
    await opened.reload();
    await expect(opened.getByLabel("Access code")).toBeVisible();
    await team.close();

    await page.goto("/dashboard/system");
    const history = await settledMain();
    await expect(history).toContainText("Sent support report SUP-TEST-2345");
    await expect(history).toContainText("The Auvyra team opened the debug page");
    await expect(history).toContainText("Ended the Auvyra team's debug access");
  });

  test("follows every change on GitHub, hands it to the updater only with tester details, and can follow releases instead", async () => {
    // The station writes requests to the updater's inbox, and reads its status from the outbox.
    mkdirSync(path.join(UPDATES_DIR, "outbox"), { recursive: true });
    const COMMIT = "c0ffee1111111111111111111111111111111111";
    const updaterSays = (state: string, extra = "") =>
      writeFileSync(path.join(UPDATES_DIR, "outbox", "status"), `STATE=${state}\nSTEP=\nFROM=\nMESSAGE=\nFINISHED_AT=\n${extra}HEARTBEAT=${new Date().toISOString()}\n`);

    await page.goto("/dashboard/updates");
    await expect(page.getByRole("heading", { name: "Updates" })).toBeVisible();
    await expect(page.locator("main")).toContainText("Not checked yet.");
    await expect(page.locator("main")).toContainText("The updater isn't running");
    // Signed releases are the default. A development copy, like this one, can follow every change instead.
    await expect(page.getByLabel("Follow")).toHaveValue("releases");
    await page.getByLabel("Follow").selectOption("main");
    await page.getByRole("button", { name: "Save update settings" }).click();
    await expect(page.getByText("Update settings saved.")).toBeVisible();
    await page.getByRole("button", { name: "Check now" }).click();
    await expect(page.getByRole("status").filter({ hasText: "A new change is on GitHub: c0ffee1" })).toBeVisible();
    await expect(page.locator("main")).toContainText("Fix the schedule");
    await expect(page.locator("main")).toContainText("Auvyra checks every 15 minutes.");
    await expect(page.getByRole("button", { name: "Update now" })).toHaveCount(0);

    updaterSays("idle");
    await page.reload();
    await expect(page.locator("main")).toContainText("Running");
    await page.getByRole("button", { name: "Update now" }).click();
    await page.getByRole("button", { name: "Install the change c0ffee1 now? The site restarts." }).click();
    await expect(page.getByText("Enter your testing email and invite code below first.")).toBeVisible();

    await expect(page.getByLabel("Follow")).toHaveValue("main");
    await expect(page.getByRole("combobox", { name: /^Install/ })).toHaveValue("soon");
    await expect(page.getByLabel("Install updates automatically")).toBeChecked();
    await page.getByLabel("Invite code").fill("TEST-2345");
    await page.getByLabel("Testing email").fill(EMAIL);
    await page.getByRole("button", { name: "Save update settings" }).click();
    await expect(page.getByText("Update settings saved.")).toBeVisible();
    await expect(page.getByLabel("Invite code", { exact: true })).toHaveAttribute("placeholder", "Saved");

    await page.getByRole("button", { name: "Update now" }).click();
    await page.getByRole("button", { name: "Install the change c0ffee1 now? The site restarts." }).click();
    await expect(page.getByText("The change c0ffee1 is downloaded.")).toBeVisible();
    const request = readFileSync(path.join(UPDATES_DIR, "inbox", "request"), "utf8");
    expect(request).toContain("CHANNEL=main\n");
    expect(request).toContain(`COMMIT=${COMMIT}\n`);
    expect(request).toContain("FILE=incoming/auvyra-c0ffee1.zip\n");
    expect(readFileSync(path.join(UPDATES_DIR, "inbox", "incoming", "auvyra-c0ffee1.zip"), "utf8")).toBe("PK a stand-in for the release zip");

    // Once the updater has installed that commit, the station is up to date.
    updaterSays("done", `VERSION=c0ffee1\nINSTALLED_COMMIT=${COMMIT}\n`);
    await page.reload();
    await expect(page.locator("main")).toContainText("You're up to date.");
    await expect(page.locator("main")).toContainText("from commit c0ffee1");

    // Following releases instead.
    await page.getByLabel("Follow").selectOption("releases");
    await page.getByRole("button", { name: "Save update settings" }).click();
    await expect(page.getByText("Update settings saved.")).toBeVisible();
    await page.getByRole("button", { name: "Check now" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Auvyra 9.9.9 is out, released 2026-11-07." })).toBeVisible();

    // The updater's report shows up on the page.
    updaterSays("rolled-back", "VERSION=9.9.9\nMESSAGE=Version 9.9.9 didn't start, so the station went back to 0.1.0.\n");
    await page.reload();
    await expect(page.locator("main")).toContainText("Rolled back");
    await expect(page.locator("main")).toContainText("Version 9.9.9 didn't start, so the station went back to 0.1.0.");
    await page.goto("/dashboard/system");
    await expect(await settledMain()).toContainText("Started the update to the change c0ffee1");
  });

  test("shows the patch notes for the installed version", async () => {
    await page.goto("/dashboard/whats-new");
    const main = await settledMain();
    await expect(main.getByRole("heading", { name: "What's New" })).toBeVisible();
    await expect(main).toContainText("Installed");
    await expect(main).toContainText("The first public version.");
    // From CHANGELOG.md, sections and all.
    await expect(main.getByRole("heading", { name: "The dashboard" }).first()).toBeVisible();
  });

  test("writes promotions for auvyra.org, which need the station on https", async () => {
    await page.goto("/dashboard/promotions");
    const main = await settledMain();
    await expect(main.getByRole("heading", { name: "Promotions" })).toBeVisible();
    await main.getByLabel("List this station").check();
    await main.getByLabel("About the station").fill("Late-night radio for the harbour.");
    await main.getByRole("button", { name: "Add an event, offer or news" }).click();
    await main.getByLabel("Title").fill("Live on the pier");
    await main.getByRole("button", { name: "Save and send to auvyra.org" }).click();
    // This test station is on plain http, so nothing can be sent, and it says why.
    await expect(main.getByText("Promotions need your website on https")).toBeVisible();
  });

  test("checks S3 storage before using it, and keeps the secret to itself", async () => {
    await page.goto("/dashboard/storage");
    const main = await settledMain();
    await main.getByLabel("The Media Library's pictures").check();
    await main.getByRole("button", { name: "Save" }).click();
    await expect(main.getByRole("alert")).toContainText("Fill in the endpoint, bucket, access key and secret");
    await main.getByLabel("Endpoint").fill("http://169.254.169.254");
    await main.getByLabel("Bucket", { exact: true }).fill("station-bucket");
    await main.getByLabel("Access key").fill("key-id");
    await main.getByLabel("Secret").fill("a-secret-that-must-not-come-back");
    await main.getByRole("button", { name: "Test connection" }).click();
    await expect(main.getByRole("alert")).toContainText("isn't allowed");
    await main.getByRole("button", { name: "Save" }).click();
    await expect(main.getByRole("alert")).toContainText("Not saved");
    await page.reload();
    expect(await page.content()).not.toContain("a-secret-that-must-not-come-back");
    await expect((await settledMain()).getByLabel("Endpoint")).toHaveValue("");
  });
});

test.describe("phone layout", () => {  test("nothing scrolls sideways", async ({ browser }) => {
    const phone = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 390, height: 844 }, storageState: await context.storageState() });
    const mobile = await phone.newPage();
    const paths = [
      "/", "/listen", "/schedule?week=2026-11-02", "/presenters", "/news", "/articles", "/recently-played", "/contact", "/about",
      "/dashboard", "/dashboard/articles", "/dashboard/articles/new", "/dashboard/schedule?week=2026-11-02", "/dashboard/schedule/new",
      "/dashboard/presenters", "/dashboard/navigation", "/dashboard/pages", "/dashboard/contact", "/dashboard/settings",
      "/events", "/competitions", "/polls", "/podcasts", "/shoutouts", "/search?q=late", "/shows/late-transit",
      "/dashboard/studio", "/dashboard/shoutouts", "/dashboard/polls", "/dashboard/polls/new", "/dashboard/competitions", "/dashboard/competitions/new", "/dashboard/events", "/dashboard/events/new", "/dashboard/subscribers", "/dashboard/newsletter", "/dashboard/newsletter/new", "/dashboard/listeners", "/dashboard/notices", "/dashboard/seasonal", "/dashboard/announcements", "/dashboard/live", "/desk", "/dashboard/app",
      "/apply", "/requests", "/charts", "/dashboard/users", "/dashboard/team", "/dashboard/analytics", "/dashboard/media", "/dashboard/autodj", "/dashboard/playlists",
      "/dashboard/requests", "/dashboard/applications", "/dashboard/system", "/dashboard/support", "/dashboard/updates", "/dashboard/account",
    ];
    const overflowing: string[] = [];
    for (const path of paths) {
      const problem = await findHorizontalOverflow(mobile, path);
      if (problem) overflowing.push(problem);
    }
    expect(overflowing).toEqual([]);

    await mobile.goto("/");
    await mobile.getByRole("button", { name: "Open menu" }).click();
    await expect(mobile.getByRole("navigation", { name: "Mobile" })).toBeVisible();
    await expect(mobile.getByRole("navigation", { name: "Mobile" }).getByRole("link", { name: "Search" })).toBeVisible();
    await phone.close();
  });
});

test.describe("roles", () => {
  test("viewers can look but not change anything", async () => {
    await setOwnerRole("viewer");
    for (const path of ["/dashboard/settings", "/dashboard/integrations", "/dashboard/database", "/dashboard/schedule/new", "/dashboard/presenters/new", "/dashboard/news/new", "/dashboard/appearance", "/dashboard/navigation", "/dashboard/contact", "/dashboard/pages/new", "/dashboard/users", "/dashboard/system", "/dashboard/autodj", "/dashboard/playlists", "/dashboard/requests", "/dashboard/applications", "/dashboard/studio", "/dashboard/shoutouts", "/dashboard/polls", "/dashboard/competitions/new", "/dashboard/events", "/dashboard/subscribers", "/dashboard/newsletter", "/dashboard/newsletter/new", "/dashboard/listeners", "/dashboard/notices", "/dashboard/support", "/dashboard/updates", "/dashboard/seasonal", "/dashboard/announcements", "/dashboard/app"]) {
      await page.goto(path);
      await expect(await settledMain(), path).toContainText("do not have access");
    }
    await page.goto("/dashboard/articles");
    await expect(await settledMain()).not.toContainText("New article");
    await expect(page.getByRole("navigation", { name: "Filter by status" }).getByRole("link")).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("Draft");

    const menu = page.getByRole("navigation", { name: "Dashboard" });
    for (const hidden of ["Studio", "Shoutouts", "Polls", "Contact Submissions", "Applications", "Site Builder", "Integrations", "User Management", "System Settings", "Media Library", "Song Requests"]) {
      await expect(menu.getByRole("link", { name: hidden, exact: true }), hidden).toHaveCount(0);
    }
    for (const shown of ["Dashboard", "News", "Schedule", "Team Members"]) await expect(menu.getByRole("link", { name: shown, exact: true }), shown).toBeVisible();

    await page.getByRole("button", { name: "Search the dashboard" }).click();
    await page.getByPlaceholder("Go to…").fill("settings");
    await expect(page.getByRole("dialog")).toContainText("No matching pages.");
    await page.keyboard.press("Escape");

    await page.goto("/dashboard");
    await settledMain();
    await expect(page.getByText("Quick actions")).toHaveCount(0);
    await expect(page.getByText("Recent activity")).toHaveCount(0);
  });

  test("writers only get news and articles", async () => {
    await setOwnerRole("writer");
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: "Hello, Test Owner" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create article" })).toBeVisible();
    await expect(page.getByText("Current listeners")).toHaveCount(0);
    const menu = page.getByRole("navigation", { name: "Dashboard" }).getByRole("link");
    await expect(menu).toHaveText(["Dashboard", "News", "Articles", "Media Library"]);
    for (const path of ["/dashboard/analytics", "/dashboard/station", "/dashboard/now-playing", "/dashboard/recently-played", "/dashboard/schedule", "/dashboard/presenters", "/dashboard/team", "/dashboard/pages", "/dashboard/studio"]) {
      await page.goto(path);
      await expect(await settledMain(), path).toContainText("do not have access");
    }
    expect((await page.request.get("/api/dashboard/now-playing")).status()).toBe(403);
    await setOwnerRole("presenter");
  });

  test("gives presenters their own dashboard, once their login is linked", async () => {
    await page.goto("/dashboard");
    await expect(page.getByText("is not linked to a presenter profile")).toBeVisible();
    await expect(page.getByRole("link", { name: "Open the Studio" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0);

    await setOwnerRole("owner");
    await page.goto("/dashboard/presenters");
    await (await settledMain()).getByRole("link", { name: /Ana Reyes/ }).click();
    await page.getByLabel(/^Login account/).selectOption({ label: "Test Owner" });
    await page.getByRole("button", { name: "Save presenter" }).click();
    await expect(page.getByText("Presenter saved.")).toBeVisible();
    await setOwnerRole("presenter");

    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: "Hello, Ana Reyes" })).toBeVisible();
    await expect(page.locator("main")).toContainText("Late Transit");
    await expect(page.locator("main")).toContainText("Your last show");
    await expect(page.locator("main")).toContainText(/\d+ shoutouts? waiting/);
    const menu = page.getByRole("navigation", { name: "Dashboard" });
    for (const hidden of ["Presenter Dashboard", "Media Library", "Polls", "Newsletter", "Integrations"]) await expect(menu.getByRole("link", { name: hidden, exact: true }), hidden).toHaveCount(0);
    for (const shown of ["Dashboard", "Studio", "Shoutouts", "Schedule"]) await expect(menu.getByRole("link", { name: shown, exact: true }), shown).toBeVisible();

    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await page.getByLabel("Biography").fill("Late-night selector, now with more jazz.");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("Profile saved.")).toBeVisible();
    await page.goto("/presenters/ana-reyes");
    await expect(page.locator("main")).toContainText("now with more jazz");

    await page.goto("/dashboard/news/new");
    await expect(await settledMain()).toContainText("do not have access");
    await setOwnerRole("owner");
  });

  test("writers can draft but not publish", async () => {
    await setOwnerRole("writer");
    await page.goto("/dashboard/news/new");
    await page.locator(".tiptap").waitFor();
    await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
    await page.locator('input[maxlength="200"]').fill("Presenter Draft");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page).toHaveURL(/news\/[0-9a-f-]{36}$/);
    const presenterDraft = page.url();

    await page.goto("/dashboard/news?status=draft");
    await expect(await settledMain()).toContainText("Presenter Draft");
    await page.goto("/dashboard/news");
    await expect(await settledMain()).not.toContainText("Presenter Draft");
    await page.goto("/dashboard");
    await expect(page.locator("main")).toContainText("Presenter Draft");
    await expect(page.getByRole("link", { name: "Create news post" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Add presenter" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Customize website" })).toHaveCount(0);

    await page.goto(`${presenterDraft}/preview`);
    await expect(page.getByRole("heading", { name: "Presenter Draft", level: 1 })).toBeVisible();
    await setOwnerRole("viewer");
    for (const address of [presenterDraft, `${presenterDraft}/preview`]) {
      await page.goto(address);
      await page.waitForFunction(() => !document.querySelector("[aria-busy=true]"));
      await expect(page.getByRole("heading", { name: "Presenter Draft" })).toHaveCount(0);
      expect(await page.locator("body").innerText(), address).not.toContain("Presenter Draft");
    }
    await setOwnerRole("writer");

    await page.goto("/dashboard/pages/new");
    await expect(await settledMain()).toContainText("do not have access");
    await page.goto("/dashboard/polls");
    await expect(await settledMain()).toContainText("do not have access");
    expect((await page.request.get("/api/dashboard/subscribers")).status()).toBe(403);
    expect((await page.request.post("/api/system/import", { data: "{}", headers: { origin: BASE_URL } })).status()).toBe(403);
    await setOwnerRole("presenter");
    await page.goto("/dashboard/studio");
    await expect(await settledMain()).toContainText("Song requests");
    await page.goto("/dashboard/shoutouts");
    await expect(await settledMain()).toContainText("Shoutouts and comments");
    await setOwnerRole("owner");
  });
});

test.describe("sessions", () => {
  test("signs out, returns to the page you wanted, and keeps your email on failure", async () => {
    await page.goto("/dashboard");
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByText("Sign out").click();
    await expect(page).toHaveURL(/\/login$/);

    await page.goto("/dashboard/settings");
    await expect(page).toHaveURL(/\/login/);
    await page.locator('[name="email"]').fill(EMAIL);
    await page.locator('[name="password"]').fill("this-is-the-wrong-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("do not match")).toBeVisible();
    await expect(page.locator('[name="email"]')).toHaveValue(EMAIL);

    await page.locator('[name="password"]').fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/dashboard\/settings$/);
  });

  test("slows down guesses at an account, but never locks out the right password", async () => {
    const guest = await context.browser()!.newContext({ baseURL: BASE_URL });
    const login = await guest.newPage();
    await login.goto("/login");
    // Someone guesses at the owner's account. Fewer than ten, so no sign-in alert is sent.
    for (let attempt = 0; attempt < 6; attempt += 1) {
      await login.locator('[name="email"]').fill(EMAIL);
      await login.locator('[name="password"]').fill("a-wrong-password");
      await login.getByRole("button", { name: "Sign in" }).click();
      await expect(login.locator("main")).toContainText("That email and password do not match.");
      await expect(login.locator("main")).not.toContainText("Too many attempts");
    }
    // The owner still gets in, only a little slower.
    const started = Date.now();
    await login.locator('[name="email"]').fill(EMAIL);
    await login.locator('[name="password"]').fill(PASSWORD);
    await login.getByRole("button", { name: "Sign in" }).click();
    await expect(login).toHaveURL(/\/dashboard/);
    expect(Date.now() - started).toBeGreaterThanOrEqual(900);
    await guest.close();
  });
});

test("captures screenshots when asked", async () => {
  const directory = process.env.E2E_SCREENSHOTS;
  test.skip(!directory, "Set E2E_SCREENSHOTS to a folder");
  await page.goto("/");
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${directory}/home.png`, fullPage: true });
  for (const [name, path] of [["listen", "/listen"], ["schedule", "/schedule"], ["news", "/news"], ["news-post", "/news/new-transmitter-online"], ["presenters", "/presenters"], ["presenter", "/presenters/ana-reyes"], ["recently-played", "/recently-played"], ["contact", "/contact"], ["apply", "/apply"], ["missing", "/does-not-exist"], ["requests", "/requests"], ["charts", "/charts"], ["builder", "/builder"], ["system", "/dashboard/system"]] as const) {
    await page.goto(path);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${directory}/${name}.png` });
  }
  await page.goto("/builder");
  await tool("Theme").click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${directory}/builder-theme.png` });
});

test.describe("listener features", () => {
  test("takes song requests, and explains a refusal", async () => {
    await page.goto("/requests");
    await page.getByLabel("Search songs").fill("harbor");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page).toHaveURL(/q=harbor/);
    await expect(page.locator("main")).toContainText("Harbor Lights");
    await expect(page.locator("main")).not.toContainText("Night Ferry");
    await page.getByRole("button", { name: "Request Harbor Lights" }).click();
    await expect(page.getByText("Requested. Listen out for it.")).toBeVisible();
    const actions = (await (await page.request.get("http://127.0.0.1:4010/__actions")).json()) as string[];
    expect(actions).toContain("POST /request/r1");

    await page.getByRole("link", { name: "Add a shoutout" }).click();
    await expect(page.locator("#shoutout").getByLabel("Your shoutout")).toBeInViewport();

    await page.goto("/requests?q=ferry");
    await page.getByRole("button", { name: "Request Night Ferry" }).click();
    await expect(page.getByText("That song has already been requested.")).toBeVisible();

    await page.goto("/requests?q=anchor");
    await page.getByRole("button", { name: "Request Old Anchor" }).click();
    const refusal = page.getByRole("alert").filter({ hasText: "played recently" });
    await expect(refusal).toContainText("This song or artist played recently.");
    await expect(page.locator("main")).not.toContainText("/var/azuracast");
    await expect(page.getByRole("button", { name: "Request Old Anchor" })).toBeVisible();
  });

  test("lets a browser like a track once, and charts it", async () => {
    await page.goto("/");
    await page.getByRole("button", { name: "Like this track, 0 likes" }).click();
    await expect(page.getByRole("button", { name: "You like this track, 1 likes" })).toBeDisabled();
    await page.reload();
    await expect(page.getByRole("button", { name: "You like this track, 1 likes" })).toBeVisible();
    await page.goto("/charts");
    await expect(page.locator("main")).toContainText("Paper Satellites");
  });

  test("holds shoutouts for approval, then shows them on the wall", async () => {
    await page.goto("/listen");
    await page.getByLabel("Your name").fill("Night Owl");
    await page.getByLabel("Your shoutout").fill("Hello to everyone on the late shift!");
    await page.getByRole("button", { name: "Send shoutout" }).click();
    await expect(page.getByText("Your shoutout is on its way")).toBeVisible();
    await page.goto("/shoutouts");
    await expect(page.locator("main")).not.toContainText("late shift");

    await page.goto("/dashboard/studio");
    await expect(page.locator("main")).toContainText("late shift");
    await page.goto("/dashboard/shoutouts");
    await expect(await settledMain()).toContainText("late shift");
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.locator("main")).not.toContainText("late shift");

    await page.goto("/shoutouts");
    await expect(page.locator("main")).toContainText("Hello to everyone on the late shift!");
  });

  test("hides a shoutout with a blocked word, and can publish the rest straight away", async () => {
    await page.goto("/dashboard/system");
    await page.getByLabel("Blocked words").fill("spamword");
    await page.getByLabel("Publish shoutouts and comments without waiting for approval").check();
    await page.getByRole("button", { name: "Save system settings" }).click();
    await expect(page.getByText("saved", { exact: false }).first()).toBeVisible();

    await page.goto("/shoutouts");
    await page.getByLabel("Your name").fill("Spammer");
    await page.getByLabel("Your shoutout").fill("buy this spamword today");
    await page.getByRole("button", { name: "Send shoutout" }).click();
    await expect(page.getByRole("status")).toContainText("on its way");
    await page.reload();
    await expect(page.locator("main")).not.toContainText("spamword today");
    await page.getByLabel("Your name").fill("Regular");
    await page.getByLabel("Your shoutout").fill("Morning from the docks");
    await page.getByRole("button", { name: "Send shoutout" }).click();
    await expect(page.getByText("Your shoutout is live.")).toBeVisible();
    await page.reload();
    await expect(page.locator("main")).toContainText("Morning from the docks");

    await page.goto("/dashboard/system");
    await page.getByLabel("Blocked words").fill("");
    await page.getByLabel("Publish shoutouts and comments without waiting for approval").uncheck();
    await page.getByRole("button", { name: "Save system settings" }).click();
    await expect(page.getByText("saved", { exact: false }).first()).toBeVisible();
  });

  test("runs a poll from draft to results", async () => {
    await page.goto("/dashboard/polls/new");
    await page.getByLabel("Question").fill("Best time to listen?");
    await page.getByLabel("Option 1", { exact: true }).fill("Morning");
    await page.getByLabel("Option 2", { exact: true }).fill("Night");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/polls\/[0-9a-f-]{36}$/);

    await page.goto("/polls");
    await expect(page.locator("main")).not.toContainText("Best time to listen?");
    await page.goto("/dashboard/polls");
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await expect(page.getByRole("button", { name: "Close", exact: true })).toBeVisible();

    await page.goto("/polls");
    await page.getByRole("button", { name: "Night" }).click();
    await expect(page.locator("main")).toContainText("Night (your vote)");
    await expect(page.locator("main")).toContainText("100%");
    await page.reload();
    await expect(page.locator("main")).toContainText("Night (your vote)");

    await page.goto("/");
    await expect(page.locator("main")).toContainText("Best time to listen?");
    await page.goto("/dashboard/polls");
    await expect(await settledMain()).toContainText("1 vote");
  });

  test("runs a competition, keeps one entry per email and draws a winner", async () => {
    await page.goto("/dashboard/competitions/new");
    await page.getByLabel("Title").fill("Win festival tickets");
    await page.getByLabel("Prize").fill("Two weekend passes");
    await page.getByLabel("Question for entrants").fill("Which city hosts us?");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/competitions\/[0-9a-f-]{36}$/);
    const path = new URL(page.url()).pathname.replace("/dashboard", "");

    await page.goto("/dashboard/competitions");
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await expect(page.getByRole("button", { name: "Close", exact: true })).toBeVisible();

    const enter = async () => {
      await page.getByLabel("Your name").fill("Robin Entrant");
      await page.getByLabel("Email").fill("robin@example.com");
      await page.getByLabel("Which city hosts us?").fill("Harbor City");
      await page.getByRole("button", { name: "Enter now" }).click();
    };
    await page.goto("/competitions");
    await page.getByRole("link", { name: /Win festival tickets/ }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await enter();
    await expect(page.getByText("You are in. Good luck!")).toBeVisible();
    await page.reload();
    // A second entry gets the same reply, so nobody can find out who has entered, but only one is kept.
    await enter();
    await expect(page.getByText("You are in. Good luck!")).toBeVisible();

    await page.goto(`/dashboard${path}`);
    await expect(await settledMain()).toContainText("robin@example.com");
    await expect(page.locator("main").getByText("robin@example.com")).toHaveCount(1);
    await page.getByRole("button", { name: "Draw a winner" }).click();
    await expect(page.getByText("Winner: Robin Entrant.")).toBeVisible();

    await page.goto("/dashboard/competitions");
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("button", { name: "Open", exact: true })).toBeVisible();
    await page.goto(path);
    await expect(page.locator("main")).toContainText("Winner: Robin Entrant");
    await expect(page.locator("main")).not.toContainText("robin@example.com");
  });

  test("publishes an event with its own page and calendar file", async () => {
    await page.goto("/dashboard/events/new");
    await page.getByLabel("Title").fill("Harbor Street Party");
    await page.getByLabel("Starts", { exact: true }).fill("2030-06-01T14:00");
    await page.getByLabel("Location").fill("Harbor Square");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/events\/[0-9a-f-]{36}$/);
    expect((await page.request.get("/events/harbor-street-party")).status()).toBe(404);

    await page.goto("/dashboard/events");
    await page.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByRole("button", { name: "Unpublish" })).toBeVisible();

    await page.goto("/events");
    await page.getByRole("link", { name: /Harbor Street Party/ }).click();
    await expect(page).toHaveURL(/\/events\/harbor-street-party$/);
    await expect(page.locator("main")).toContainText("Harbor Square");
    const calendar = await (await page.request.get("/events/harbor-street-party/calendar.ics")).text();
    expect(calendar).toContain("SUMMARY:Harbor Street Party");
    expect(calendar).toContain("LOCATION:Harbor Square");
  });

  test("takes comments for approval, and newsletter sign-ups", async () => {
    await page.goto("/builder");
    await tool("Features").click();
    await page.getByLabel("Comments on news and articles").check();
    await page.getByLabel("Newsletter sign-up").check();
    await publish();

    await page.goto("/news/new-transmitter-online");
    await expect(page.getByRole("link", { name: "Share on WhatsApp" })).toHaveAttribute("href", /wa\.me/);
    await page.getByLabel("Your name").fill("Kit");
    await page.getByLabel("Your comment").fill("Great news for the harbor");
    await page.getByRole("button", { name: "Post comment" }).click();
    await expect(page.getByText("will appear once it has been approved")).toBeVisible();
    await page.reload();
    await expect(page.locator("main")).not.toContainText("Great news for the harbor");

    await page.goto("/dashboard/shoutouts?kind=comment");
    await expect(await settledMain()).toContainText("Great news for the harbor");
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.locator("main")).not.toContainText("Great news for the harbor");
    await page.goto("/news/new-transmitter-online");
    await expect(page.locator("main")).toContainText("Great news for the harbor");

    const footer = page.getByRole("contentinfo");
    await footer.getByRole("textbox", { name: "Email" }).fill("reader@example.com");
    await footer.getByLabel(/happy to get emails/).check();
    await footer.getByRole("button", { name: "Sign up" }).click();
    await expect(footer.getByText("Thanks for signing up.")).toBeVisible();

    await page.goto("/dashboard/subscribers");
    await expect(await settledMain()).toContainText("reader@example.com");
    const csv = await page.request.get("/api/dashboard/subscribers");
    expect(csv.headers()["content-type"]).toContain("text/csv");
    expect(await csv.text()).toContain("reader@example.com");
  });

  test("searches the site, and follows a show to its own page", async () => {
    await page.goto("/");
    await page.getByRole("banner").getByRole("link", { name: "Search" }).click();
    await page.getByLabel("Search the site").fill("transmitter");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.locator("main")).toContainText("New Transmitter Online");

    await page.goto("/search?q=late");
    await page.getByRole("link", { name: /Late Transit/ }).click();
    await expect(page).toHaveURL(/\/shows\/late-transit$/);
    await expect(page.getByRole("heading", { name: "Late Transit", level: 1 })).toBeVisible();
    expect(await (await page.request.get("/shows/late-transit/calendar.ics")).text()).toContain("SUMMARY:Late Transit");

    await page.goto("/news?q=nothing-called-this");
    await expect(page.locator("main")).toContainText("Nothing matched that search.");
    await page.goto("/news?q=transmitter");
    await expect(page.locator("main")).toContainText("New Transmitter Online");
    expect((await page.request.get("/news?q=a&q=b")).status()).toBe(200);
  });

  test("keeps its own song log, with search, charts and analytics", async () => {
    await addTrackPlays([
      { title: "Harbor Lights", artist: "The Tides", hoursAgo: 2 },
      { title: "Harbor Lights", artist: "The Tides", hoursAgo: 3 },
      { title: "Harbor Lights", artist: "The Tides", hoursAgo: 4 },
      { title: "Night Ferry", artist: "Low Tide", hoursAgo: 30 },
    ]);
    await page.goto("/recently-played?q=ferry");
    await expect(page.locator("main")).toContainText("Night Ferry");
    await expect(page.locator("main")).not.toContainText("Harbor Lights");
    await page.goto("/recently-played");
    await expect(page.locator("main")).toContainText("Harbor Lights");

    await page.goto("/charts");
    await page.getByRole("link", { name: "Most played" }).click();
    await expect(page.locator("main")).toContainText("3 plays");
    await page.getByRole("link", { name: "Top artists" }).click();
    await expect(page.locator("main")).toContainText("The Tides");

    await page.goto("/dashboard/analytics?range=7d");
    await expect(await settledMain()).toContainText("Most played tracks");
    await expect(page.locator("main")).toContainText("Harbor Lights");
    await expect(page.getByRole("img", { name: "Average listeners by day and hour" })).toBeVisible();
  });

  test("publishes recordings of live shows to Listen again, and hides one on request", async () => {
    // Off to begin with: recordings may be private, so nothing is public until the station says so.
    expect((await page.request.get("/listen-again")).status()).toBe(404);
    expect((await page.request.get("/api/public/recordings/101")).status()).toBe(404);

    // Staff see what AzuraCast recorded: the finished show, not the one still on air or the unrecorded one.
    await page.goto("/dashboard/listen-again");
    const recordings = (await settledMain()).getByRole("list", { name: "Recordings" });
    await expect(recordings.getByRole("listitem")).toHaveCount(1);
    // The DJ Mock account was linked to Ana Reyes earlier, so the recording is named after her.
    await expect(recordings).toContainText("Live with Ana Reyes");
    await expect(page.locator("main")).toContainText("Listen again is off");

    await page.goto("/builder");
    await tool("Features").click();
    await page.getByLabel("Listen again: recordings of live shows").check();
    await publish();

    await page.goto("/listen-again");
    await expect(page.locator("main")).toContainText("Live with Ana Reyes");
    await expect(page.getByLabel(/^Play Live with Ana Reyes/)).toBeVisible();
    // The audio comes through this website, with AzuraCast's key kept back, and can be skipped through.
    const whole = await page.request.get("/api/public/recordings/101");
    expect(whole.status()).toBe(200);
    expect(whole.headers()["content-type"]).toBe("audio/mpeg");
    expect(whole.headers()["accept-ranges"]).toBe("bytes");
    expect((await whole.body()).subarray(0, 3).toString()).toBe("ID3");
    const part = await page.request.get("/api/public/recordings/101", { headers: { Range: "bytes=10-19" } });
    expect(part.status()).toBe(206);
    expect(part.headers()["content-range"]).toMatch(/^bytes 10-19\/\d+$/);
    expect((await part.body()).length).toBe(10);
    // Only recordings listed on the page can be played.
    expect((await page.request.get("/api/public/recordings/102")).status()).toBe(404);
    expect((await page.request.get("/api/public/recordings/not-a-number")).status()).toBe(404);
    // And podcast apps can follow it.
    const feed = await (await page.request.get("/listen-again/feed.xml")).text();
    expect(feed).toContain("<itunes:duration>1:00:00</itunes:duration>");
    expect(feed).toMatch(/<enclosure url="[^"]+\/api\/public\/recordings\/101" length="\d+" type="audio\/mpeg" \/>/);
    expect(feed).not.toContain("good-key");

    // Hidden, it's gone from the page, the feed and the audio route.
    await page.goto("/dashboard/listen-again");
    await page.getByRole("button", { name: "Hide from listeners" }).click();
    await expect(page.getByRole("button", { name: "Show to listeners" })).toBeVisible();
    await page.goto("/listen-again");
    await expect(page.locator("main")).toContainText("There are no recordings yet");
    expect((await page.request.get("/api/public/recordings/101")).status()).toBe(404);
    expect(await (await page.request.get("/listen-again/feed.xml")).text()).not.toContain("/api/public/recordings/101");
    await page.goto("/dashboard/listen-again");
    await page.getByRole("button", { name: "Show to listeners" }).click();
    await expect(page.getByRole("button", { name: "Hide from listeners" })).toBeVisible();
  });

  test("shows the website in another language, and keeps the station's own words as they are", async () => {
    await page.goto("/builder");
    await tool("Features").click();
    await page.getByLabel("Website language").selectOption("es");
    await publish();

    await page.goto("/");
    await expect(page.locator("[data-site]")).toHaveAttribute("lang", "es");
    await expect(page.getByRole("link", { name: "Escuchar en directo" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Ir al contenido" })).toBeAttached();
    // The menu Auvyra starts with is translated. The station's own content isn't.
    await expect(page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Programación" })).toBeVisible();
    await page.goto("/schedule");
    await expect(page.locator("main")).toContainText(/lun|mar|mié|jue|vie|sáb|dom/);
    await page.goto("/shoutouts");
    await page.getByLabel("Tu nombre").fill("Kit");
    await page.getByLabel("Tu dedicatoria").fill("Saludos desde el puerto");
    await page.getByRole("button", { name: "Enviar dedicatoria" }).click();
    // The service's English answer comes back in Spanish.
    await expect(page.getByText(/dedicatoria|equipo/).last()).toBeVisible();
    await expect(page.locator("main")).not.toContainText("Thanks. Your shoutout is on its way to the team.");

    // The dashboard stays in English.
    await page.goto("/dashboard");
    await expect(page.locator("main")).not.toContainText("Escuchar en directo");

    await page.goto("/builder");
    await tool("Features").click();
    await page.getByLabel("Website language").selectOption("en");
    await publish();
    await page.goto("/");
    await expect(page.locator("[data-site]")).toHaveAttribute("lang", "en");
  });

  test("lists podcasts, and shows lyrics and the album", async () => {
    await page.goto("/podcasts");
    await page.getByRole("link", { name: /Harbor Tales/ }).click();
    await expect(page.locator("main")).toContainText("Episode one");
    await expect(page.getByLabel("Play Episode one")).toBeVisible();

    await page.goto("/listen");
    await expect(page.locator("main")).toContainText("Low Orbit");
    // The words follow the song: the line being sung, with the one before and the next one either side.
    const lyrics = page.getByRole("region", { name: "Lyrics" });
    await expect(lyrics.locator("p.font-display")).toHaveText("Over the harbor lights");
    await expect(lyrics).toContainText("Paper satellites falling");
    await expect(lyrics).toContainText("Into the low orbit");
    // Heard later than the station plays it? Holding the words back moves them to the line before.
    // A listener's own nudge starts at nothing, on top of the station's timing, and goes up to 15 seconds.
    await expect(lyrics).toContainText("0s");
    for (let step = 0; step < 31; step += 1) await lyrics.getByRole("button", { name: "Show the words later" }).click();
    await expect(lyrics).toContainText("+15s");
    await expect(lyrics.locator("p.font-display")).toHaveText("Paper satellites falling");
    // The choice is remembered.
    await page.reload();
    await expect(page.getByRole("region", { name: "Lyrics" })).toContainText("+15s");
    for (let step = 0; step < 30; step += 1) await page.getByRole("region", { name: "Lyrics" }).getByRole("button", { name: "Show the words earlier" }).click();
    // The whole song, with the line being sung picked out.
    await page.getByRole("region", { name: "Lyrics" }).getByRole("button", { name: "All lyrics" }).click();
    const all = page.getByRole("dialog");
    await expect(all).toContainText("Paper satellites falling");
    await expect(all.locator('[aria-current="true"]')).toHaveText("Over the harbor lights");
    await page.keyboard.press("Escape");
    // Hidden by a listener who doesn't want them, and back again.
    await page.getByRole("region", { name: "Lyrics" }).getByRole("button", { name: "Hide" }).click();
    await expect(page.getByRole("region", { name: "Lyrics" }).locator("p.font-display")).toHaveCount(0);
    await page.getByRole("region", { name: "Lyrics" }).getByRole("button", { name: "Show" }).click();
    // On the home page too.
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Lyrics" }).locator("p.font-display")).toHaveText("Over the harbor lights");
  });

  test("offers feeds, a calendar, an app manifest and an embeddable player", async () => {
    expect(await (await page.request.get("/feed.xml")).text()).toContain("New Transmitter Online");
    const calendar = await (await page.request.get("/schedule.ics")).text();
    expect(calendar).toContain("BEGIN:VCALENDAR");
    expect(calendar).toContain("SUMMARY:Late Transit");
    expect(((await (await page.request.get("/manifest.webmanifest")).json()) as { name: string }).name).toBe("Night Harbor Radio");

    const embed = await page.goto("/embed");
    expect(embed?.headers()["content-security-policy"]).toContain("frame-ancestors *");
    expect(embed?.headers()["x-frame-options"]).toBeUndefined();
    await expect(page.getByRole("button", { name: "Listen live" })).toBeVisible();
    expect((await page.goto("/"))?.headers()["x-frame-options"]).toBe("SAMEORIGIN");
    expect((await page.goto("/dashboard"))?.headers()["x-frame-options"]).toBe("DENY");
  });
});

test.describe("site builder", () => {
  test("keeps changes in a draft until they are published, and refuses unsafe CSS", async () => {
    await page.goto("/builder");
    await tool("Theme").click();
    await page.getByRole("radio", { name: "Daylight" }).click();
    await tool("Header").click();
    await page.getByLabel("Show the announcement").check();
    await page.getByLabel("Announcement text").fill("Summer fair this Saturday");
    await expect(canvas().getByText("Summer fair this Saturday")).toBeVisible();
    expect(await (await page.request.get("/")).text()).not.toContain("Summer fair this Saturday");

    await tool("Advanced").click();
    await page.getByLabel("CSS", { exact: true }).fill("</style><script>alert(1)</script>");
    await expect(page.getByRole("status")).toContainText("Custom CSS cannot contain <");
    await page.getByRole("textbox", { name: "CSS", exact: true }).fill("main { outline: 0 }");
    await publish();

    await page.goto("/");
    await expect(page.getByText("Summer fair this Saturday")).toBeVisible();
    const background = await page.evaluate(() => getComputedStyle(document.querySelector("main")!).getPropertyValue("--background"));
    expect(background.trim().toLowerCase()).toBe("#f7f7fb");
  });

  test("drops sections on the page, edits them in place, and undoes", async () => {
    await page.goto("/builder");
    await tool("Theme").click();
    await page.getByRole("radio", { name: "Midnight" }).click();
    await tool("Add").click();
    await canvas().locator('[data-builder-id="on-air"]').waitFor();
    await page.locator('[data-template="banner-card"]').dragTo(canvas().locator('[data-builder-id="on-air"]'));
    const heading = canvas().getByRole("heading", { name: "Advertise with us" });
    await expect(heading).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Settings" }).getByLabel("Heading", { exact: true })).toHaveValue("Advertise with us");

    await heading.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type("Sponsor the show");
    await canvas().locator("footer").click();
    await expect(page.getByRole("status")).toHaveText("Draft saved");
    await expect(canvas().getByRole("heading", { name: "Sponsor the show" })).toBeVisible();

    await page.getByRole("button", { name: "Undo" }).click();
    await expect(canvas().getByRole("heading", { name: "Advertise with us" })).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(canvas().getByRole("heading", { name: "Advertise with us" })).toHaveCount(0);
    await page.getByRole("button", { name: "Redo" }).click();
    await expect(canvas().getByRole("heading", { name: "Advertise with us" })).toBeVisible();

    await canvas().getByRole("heading", { name: "Advertise with us" }).click();
    await canvas().getByRole("button", { name: "Duplicate" }).click();
    await expect(canvas().getByRole("heading", { name: "Advertise with us" })).toHaveCount(2);
    await canvas().getByRole("button", { name: "Delete" }).click();
    await expect(canvas().getByRole("heading", { name: "Advertise with us" })).toHaveCount(1);

    await canvas().getByRole("heading", { name: "Advertise with us" }).click();
    await page.getByRole("complementary", { name: "Settings" }).getByLabel("Button link").fill("/contact");
    await publish();
    await page.goto("/");
    await page.getByRole("link", { name: "Get in touch" }).click();
    await expect(page).toHaveURL(/\/contact$/);
  });

  test("retitles and hides pages, adds to them, and turns features off", async () => {
    await page.goto("/builder");
    await page.getByLabel("Page", { exact: true }).selectOption("news");
    await tool("Page").click();
    await page.getByLabel("Page title").fill("Station Diary");
    await tool("Add").click();
    await page.getByRole("button", { name: "Add Quote", exact: true }).click();
    await expect(canvas().getByText("The best station around.")).toBeVisible();

    await page.getByLabel("Page", { exact: true }).selectOption("recently-played");
    await tool("Page").click();
    await page.getByLabel("Hide this page from the website").check();
    await tool("Features").click();
    await page.getByLabel("Sleep timer").uncheck();
    await expect(page.getByLabel("Embed code")).toHaveValue(/\/embed/);
    await publish();

    await page.goto("/news");
    await expect(page.getByRole("heading", { name: "Station Diary", level: 1 })).toBeVisible();
    await expect(page.locator("main")).toContainText("The best station around.");
    expect((await page.request.get("/recently-played")).status()).toBe(404);
    await page.goto("/listen");
    await expect(page.getByLabel("Stream quality")).toBeVisible();
    await expect(page.getByLabel("Sleep timer")).toHaveCount(0);
  });

  test("restyles the whole site from the Design tool", async () => {
    await page.goto("/builder");
    await tool("Design").click();
    await page.getByLabel("Buttons").selectOption("pill");
    await page.getByLabel("Section headings").selectOption("filled");
    await page.getByLabel("Site width").selectOption("wide");
    await page.getByLabel("Player bar").selectOption("compact");
    await page.getByLabel("Pattern").selectOption("dots");
    await page.getByLabel("Audio bar style").selectOption("mirror");
    await page.getByLabel("Scrolling now playing line under the header").check();
    await expect(canvas().locator("[data-site]")).toHaveAttribute("data-buttons", "pill");
    await publish();

    await page.goto("/news");
    const site = page.locator("[data-site]");
    await expect(site).toHaveAttribute("data-pattern", "dots");
    expect(await site.evaluate((element) => getComputedStyle(element).getPropertyValue("--site-width"))).toBe("88rem");
    const radius = await page.getByRole("banner").getByRole("link", { name: "Listen live" }).evaluate((element) => getComputedStyle(element).borderRadius);
    expect(radius).toBe("9999px");
    await expect(page.getByRole("banner")).toContainText("Now playing: Paper Satellites");
    const bar = await page.getByRole("complementary", { name: "Live player" }).boundingBox();
    expect(bar?.width).toBeLessThanOrEqual(320);
  });

  test("builds a theme from your own colors, and warns about unreadable ones", async () => {
    await page.goto("/builder");
    await tool("Theme").click();
    await page.getByRole("radio", { name: "Your own colors" }).click();
    await page.getByLabel("Page background value").fill("#102030");
    await page.getByLabel("Text value", { exact: true }).fill("#112233");
    await expect(page.getByText("Your text is hard to read on this background.")).toBeVisible();
    await page.getByLabel("Text value", { exact: true }).fill("#fafafa");
    await expect(page.getByText("Your text is hard to read on this background.")).toHaveCount(0);
    await expect(page.getByRole("status")).toHaveText("Draft saved");
    await expect.poll(() => canvas().locator("[data-site]").evaluate((element) => getComputedStyle(element).getPropertyValue("--background"))).toBe("#102030");
  });

  test("uploads and picks images without leaving the builder", async () => {
    await page.goto("/builder");
    await tool("Theme").click();
    await page.getByRole("button", { name: "Choose Logo" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Choose an image");
    await dialog.getByTestId("picker-input").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: onePixelPng });
    await expect(page.getByRole("textbox", { name: "Logo", exact: true })).toHaveValue(/^http.*\/media\/[0-9a-f-]{36}$/);
    await expect(dialog).toHaveCount(0);

    await tool("Add").click();
    await page.getByRole("button", { name: "Add Image", exact: true }).click();
    await settings().getByRole("button", { name: "Choose Image" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Use logo.png" }).click();
    await expect(settings().getByRole("textbox", { name: "Image", exact: true })).toHaveValue(/^\/media\/[0-9a-f-]{36}$/);
    await expect(canvas().locator('img[src^="/media/"]').first()).toBeVisible();
  });

  test("adds new kinds of section, and controls when each one shows", async () => {
    await page.goto("/builder");
    await page.getByLabel("Search designs").fill("big numbers");
    await page.getByRole("button", { name: "Add Big numbers" }).click();
    await expect(canvas().getByText("Live on air")).toBeVisible();

    await page.getByLabel("Search designs").fill("rise in");
    await page.getByRole("button", { name: "Add Cards that rise in" }).click();
    await expect(canvas().getByText("Drive time")).toBeVisible();
    await canvas().locator('[data-animate="rise"]').scrollIntoViewIfNeeded();
    await expect(canvas().locator('[data-animate="rise"]')).toHaveCSS("opacity", "1");

    await page.getByLabel("Search designs").fill("embed");
    await page.getByRole("button", { name: "Add Embed code" }).click();
    await settings().getByLabel("Embed code").fill('<p id="inside">Hello</p>');
    const frame = canvas().locator('iframe[title="Embedded content"]');
    await expect(frame).toHaveAttribute("sandbox", /allow-scripts/);
    expect(await frame.getAttribute("sandbox")).not.toContain("allow-same-origin");

    await page.getByLabel("Search designs").fill("countdown");
    await page.getByRole("button", { name: "Add Countdown", exact: true }).click();
    await settings().getByLabel("Heading", { exact: true }).fill("Festival countdown");
    await settings().getByLabel("Count down to").fill("2031-01-01T12:00");
    await settings().getByRole("button", { name: "More options" }).click();
    await settings().getByLabel("Show on").selectOption("desktop");
    await expect(canvas().getByText("Mins", { exact: true })).toBeVisible();

    await page.getByLabel("Search designs").fill("button banner");
    await expect(page.getByText("Nothing matched that.")).toBeVisible();
    await page.getByLabel("Search designs").fill("");
    await page.getByRole("button", { name: "Add Quote on a panel" }).click();
    await settings().getByLabel("Show until").fill("2001-01-01");
    await expect(canvas().getByText("I have it on every morning.")).toBeVisible();
    await publish();

    await page.goto("/");
    await expect(page.locator("main")).toContainText("Live on air");
    const risen = page.locator('[data-animate="rise"]');
    await risen.scrollIntoViewIfNeeded();
    await expect(risen).toHaveCSS("opacity", "1");
    await expect(page.locator("main")).not.toContainText("I have it on every morning.");
    await expect(page.locator("main").getByText("Festival countdown")).toBeHidden();
    await page.setViewportSize({ width: 500, height: 800 });
    await expect(page.locator("main").getByText("Festival countdown")).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 720 });
  });

  test("works from the keyboard, on the page and in the panels", async () => {
    await page.goto("/builder");
    await canvas().getByText("Live on air").click();
    await expect(settings().getByRole("heading", { name: "Stats" })).toBeVisible();
    await page.keyboard.press("Control+d");
    await expect(canvas().getByText("Live on air")).toHaveCount(2);
    await page.keyboard.press("Delete");
    await expect(canvas().getByText("Live on air")).toHaveCount(1);
    await page.keyboard.press("Control+z");
    await expect(canvas().getByText("Live on air")).toHaveCount(2);
    await canvas().getByText("Live on air").first().click();
    await page.keyboard.press("Escape");
    await expect(settings()).toContainText("Select something on the page");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(canvas().getByText("Live on air")).toHaveCount(1);

    await page.getByLabel("Zoom").selectOption("0.5");
    await expect(page.locator('iframe[title="Website preview"]')).toHaveCSS("transform", "matrix(0.5, 0, 0, 0.5, 0, 0)");
  });

  test("saves sections for reuse, and copies them between pages", async () => {
    await page.goto("/builder");
    await canvas().getByText("Live on air").click();
    await settings().getByRole("button", { name: "Save for reuse" }).click();
    await settings().getByLabel("Saved section name").fill("Station facts");
    await settings().getByRole("button", { name: "Save", exact: true }).click();
    await settings().getByLabel("Copy to another page").selectOption("contact");
    await expect(settings().getByText("Copied to Contact.")).toBeVisible();

    await page.getByLabel("Page", { exact: true }).selectOption("apply");
    await tool("Add").click();
    await page.getByRole("button", { name: "Station facts", exact: true }).click();
    await expect(canvas().getByText("Live on air")).toBeVisible();
    await settings().getByLabel("Place on the page").selectOption("above");
    await publish();

    await page.goto("/contact");
    await expect(page.locator("main")).toContainText("Live on air");
    await page.goto("/apply");
    const above = await page.locator("main").getByText("Live on air").boundingBox();
    const body = await page.locator("main").getByText("not recruiting", { exact: false }).or(page.getByRole("heading", { name: "Your application" })).first().boundingBox();
    expect(above!.y).toBeLessThan(body!.y);
  });

  test("makes a new page, and gives it its own search details", async () => {
    await page.goto("/builder");
    await tool("Page").click();
    await page.getByLabel("New page name").fill("Listen");
    await page.getByRole("button", { name: "Add page" }).click();
    await expect(page.getByText("This address is used by a built-in page.")).toBeVisible();

    await page.getByLabel("New page name").fill("Our history");
    await page.getByRole("button", { name: "Add page" }).click();
    await expect(page.getByLabel("Page", { exact: true })).toHaveValue("our-history");
    await expect(canvas().getByRole("heading", { name: "Our history", level: 1 })).toBeVisible();
    expect((await page.request.get("/our-history")).status()).toBe(404);

    await page.getByLabel("Search title").fill("The story of the harbor");
    await page.getByLabel("Visible on your website").check();
    await expect.poll(async () => (await page.request.get("/our-history")).status()).toBe(200);
    await publish();
    await page.goto("/our-history");
    await expect(page).toHaveTitle(/The story of the harbor/);
  });

  test("offers starter designs, and undo brings the old one back", async () => {
    await page.goto("/builder");
    await tool("Starters").click();
    await page.getByRole("button", { name: "Use the Community radio design" }).click();
    await expect(canvas().locator("[data-site]")).toHaveAttribute("data-cards", "elevated");
    await expect(page.getByRole("status")).toHaveText("Draft saved");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(canvas().locator("[data-site]")).toHaveAttribute("data-cards", "outlined");
    await page.getByRole("button", { name: "Use the Classic station design" }).click();
    await expect(canvas().locator("[data-site]")).toHaveAttribute("data-buttons", "rounded");
    await publish();
    await page.goto("/");
    await expect(page.locator("[data-site]")).toHaveAttribute("data-buttons", "rounded");
  });

  test("keeps every published version, and moves designs by file", async () => {
    await page.goto("/builder");
    await tool("Header").click();
    await page.getByLabel("Footer text").fill("A later footer");
    await publish();

    await tool("History").click();
    const panel = page.getByRole("complementary", { name: "History panel" });
    await expect(panel).toContainText("Live now");
    await panel.getByRole("button", { name: /Go back to the version/ }).nth(1).click();
    await expect(panel.getByText("Loaded into your draft.")).toBeVisible();
    await expect(page.getByRole("status").first()).toContainText(/Draft saved|Saving/);
    await tool("Header").click();
    await expect(page.getByLabel("Footer text")).not.toHaveValue("A later footer");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByLabel("Footer text")).toHaveValue("A later footer");

    await tool("History").click();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export" }).click();
    expect((await download).suggestedFilename()).toBe("site-design.json");
    await page.getByTestId("design-input").setInputFiles({ name: "nope.json", mimeType: "application/json", buffer: Buffer.from('{"kind":"something-else"}') });
    await expect(page.getByText("That file is not a site design from Auvyra.")).toBeVisible();
  });

  test("adds contact details, a popup and a cookie notice", async () => {
    await page.goto("/builder");
    await tool("Extras").click();
    const panel = page.getByRole("complementary", { name: "Extras panel" });
    await panel.getByLabel("Email").fill("studio@example.com");
    await panel.getByLabel("Phone").fill("+44 20 7946 0000");
    await panel.getByLabel("Show the popup").check();
    await panel.getByLabel("Popup heading").fill("Welcome aboard");
    await panel.getByLabel("Seconds before it appears").fill("0");
    await panel.getByLabel("Show a cookie notice").check();
    await publish();

    await page.goto("/contact");
    await expect(page.getByRole("dialog")).toContainText("Welcome aboard");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("main")).toContainText("studio@example.com");
    await expect(page.getByRole("contentinfo")).toContainText("studio@example.com");
    await page.getByRole("button", { name: "Got it" }).click();
    await expect(page.getByRole("region", { name: "Cookie notice" })).toHaveCount(0);

    await page.reload();
    await expect(page.locator("main")).toContainText("studio@example.com");
    await expect(page.getByRole("region", { name: "Cookie notice" })).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.goto("/builder");
    await tool("Extras").click();
    await page.getByRole("complementary", { name: "Extras panel" }).getByLabel("Show the popup").uncheck();
    await page.getByRole("complementary", { name: "Extras panel" }).getByLabel("Show a cookie notice").uncheck();
    await publish();
  });

  test("previews a draft like a visitor, across pages and screen sizes", async ({ browser }) => {
    await page.goto("/builder");
    await tool("Header").click();
    await page.getByLabel("Announcement text").fill("Previewing this");
    await expect(canvas().getByText("Previewing this")).toBeVisible();
    await expect(page.getByRole("status")).toHaveText("Draft saved");

    await page.getByRole("button", { name: "Preview" }).click();
    await expect(page.getByRole("navigation", { name: "Builder tools" })).toHaveCount(0);
    await canvas().getByRole("banner").getByRole("link", { name: "Schedule", exact: true }).click();
    await expect(canvas().getByRole("heading", { name: "Schedule", level: 1 })).toBeVisible();
    await expect(canvas().getByText("Previewing this")).toBeVisible();

    await page.getByRole("button", { name: "Phone view" }).click();
    await expect(page.locator('iframe[title="Website preview"]')).toHaveCSS("width", "390px");

    await page.goto("/site-preview/");
    await expect(page.getByText("Viewing your draft.")).toBeVisible();
    await expect(page.getByText("Previewing this")).toBeVisible();

    const visitor = await browser.newContext({ baseURL: BASE_URL });
    const stranger = await visitor.newPage();
    await stranger.goto("/site-preview/");
    await expect(stranger).toHaveURL(/\/login/);
    await visitor.close();

    await page.goto("/builder");
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Discard" }).click();
    await expect(page.getByRole("status")).toHaveText("Up to date");
  });
});

test.describe("account", () => {
  test("changes your own password and stays signed in", async () => {
    await page.goto("/dashboard/account");
    await page.getByLabel("Current password").fill(PASSWORD);
    await page.getByLabel("New password").fill("an-even-longer-password");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByText("Password changed.")).toBeVisible();
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});

test.describe("email", () => {
  const OWNER = EMAIL;

  test("tests its settings, and never shows the password again", async () => {
    await clearMail();
    await page.goto("/dashboard/integrations");
    await page.getByLabel("Mail server").fill(MAIL_HOST);
    await page.getByLabel("Port", { exact: true }).fill(String(MAIL_PORT));
    await page.getByLabel(/^Security/).selectOption("none");
    await page.getByLabel("Username").fill("station");
    await page.locator('input[autocomplete="new-password"]').fill("the-wrong-password");
    await page.getByLabel("From name").fill("Night Harbor FM");
    await page.getByLabel("From address").fill("hello@example.com");
    await page.getByRole("button", { name: "Save email settings" }).click();
    await expect(page.getByText("Email settings saved.")).toBeVisible();

    await page.getByRole("button", { name: "Send a test email to me" }).click();
    await expect(page.getByText("The mail server refused that username or password.")).toBeVisible();

    await page.reload();
    expect(await page.content()).not.toContain("the-wrong-password");
    await expect(page.getByLabel("Mail server")).toHaveValue(MAIL_HOST);
    await expect(page.locator("main")).toContainText("Saved and encrypted. Leave empty to keep it.");
    await page.locator('input[autocomplete="new-password"]').fill("mail-password");
    await page.getByRole("button", { name: "Save email settings" }).click();
    await expect(page.getByText("Email settings saved.")).toBeVisible();
    await page.getByRole("button", { name: "Send a test email to me" }).click();
    await expect(page.getByText(`Test email sent to ${OWNER}.`)).toBeVisible();

    const [mail] = await mailTo(OWNER);
    expect(mail).toMatchObject({ subject: expect.stringContaining("Test email from"), from: expect.stringContaining("hello@example.com") });
    expect(mail?.html).toContain("Your email settings work");
    await page.reload();
    await expect(page.locator("main")).toContainText("Connected");
  });

  test("asks new subscribers to confirm, and only then writes to them", async ({ browser }) => {
    const visitor = await browser.newContext({ baseURL: BASE_URL });
    const reader = await visitor.newPage();
    await reader.goto("/");
    const footer = reader.getByRole("contentinfo");
    await footer.getByRole("textbox", { name: "Email" }).fill("confirmed@example.com");
    await footer.getByLabel(/happy to get emails/).check();
    await footer.getByRole("button", { name: "Sign up" }).click();
    await expect(footer.getByText("Check your inbox to confirm.")).toBeVisible();

    await page.goto("/dashboard/subscribers");
    await expect(await settledMain()).toContainText("Not confirmed yet");

    // Opening the link alone must do nothing, because mail scanners open every link.
    const [mail] = await mailTo("confirmed@example.com");
    await reader.goto(linkIn(mail!, "/newsletter/confirm"));
    await page.reload();
    await expect(await settledMain()).toContainText("Not confirmed yet");
    await reader.getByRole("button", { name: "Confirm my sign-up" }).click();
    await expect(reader.getByText("You are signed up. Thanks!")).toBeVisible();
    await page.reload();
    await expect(await settledMain()).not.toContainText("Not confirmed yet");

    const forged = new URL(linkIn(mail!, "/newsletter/confirm"));
    forged.searchParams.set("token", "made-up");
    await reader.goto(`${forged.pathname}${forged.search}`);
    await reader.getByRole("button", { name: "Confirm my sign-up" }).click();
    await expect(reader.getByText("That link is not valid.")).toBeVisible();
    await visitor.close();
  });

  test("writes, tests and sends a newsletter, with a way out in every copy", async ({ browser }) => {
    await clearMail();
    await page.goto("/dashboard/newsletter");
    await expect(await settledMain()).toContainText("Nothing written yet");
    await page.getByRole("link", { name: "New newsletter" }).click();
    await page.getByLabel("Subject").fill("Summer on the harbor");
    await page.locator(".tiptap").click();
    await page.keyboard.type("The late shows are back.");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page).toHaveURL(/newsletter\/[0-9a-f-]{36}$/);

    await page.getByRole("button", { name: "Send a test to me" }).click();
    await expect(page.getByText(`Test sent to ${EMAIL}.`)).toBeVisible();
    const [test] = await mailTo(EMAIL);
    expect(test?.subject).toBe("Test: Summer on the harbor");

    await page.getByRole("button", { name: "Send to subscribers" }).click();
    await page.getByRole("button", { name: /Yes, email \d+ (person|people)/ }).click();
    await expect(page).toHaveURL(/\/dashboard\/newsletter$/);

    const [mail] = await mailTo("confirmed@example.com");
    expect(mail).toMatchObject({ subject: "Summer on the harbor", listUnsubscribePost: "List-Unsubscribe=One-Click" });
    expect(mail?.html).toContain("The late shows are back.");
    // The subscriber who signed up before email was set up gets it too.
    await mailTo("reader@example.com");

    await expect(async () => {
      await page.reload();
      await expect(await settledMain()).toContainText(/Sent .* to 2 people/);
    }).toPass({ timeout: 30_000 });

    const oneClick = /<(.+)>/.exec(mail!.listUnsubscribe)?.[1] ?? "";
    expect((await page.request.post(oneClick, { form: { "List-Unsubscribe": "One-Click" } })).status()).toBe(200);
    expect((await page.request.post(`${oneClick.split("token=")[0]}token=made-up`)).status()).toBe(400);

    const [other] = await mailTo("reader@example.com");
    const anonymous = await browser.newContext({ baseURL: BASE_URL });
    const reader = await anonymous.newPage();
    await reader.goto(linkIn(other!, "/newsletter/unsubscribe"));
    await reader.getByRole("button", { name: "Unsubscribe me" }).click();
    await expect(reader.getByText("You have been unsubscribed.")).toBeVisible();
    await anonymous.close();

    await page.goto("/dashboard/subscribers");
    const main = await settledMain();
    await expect(main).not.toContainText("confirmed@example.com");
    await expect(main).not.toContainText("reader@example.com");
  });
});

test.describe("notifications", () => {
  const notifications = () => page.getByRole("button", { name: /^Notifications/ });

  async function sendMessage(browser: Browser, subject: string) {
    const visitor = await browser.newContext({ baseURL: BASE_URL });
    const stranger = await visitor.newPage();
    await stranger.goto("/contact");
    const form = stranger.getByRole("main");
    await form.getByLabel("Your name").fill("Rowan");
    await form.getByLabel("Email").fill("rowan@example.com");
    await form.getByLabel("Subject").fill(subject);
    await form.getByLabel("Message").fill("Hello from the harbor wall.");
    await form.getByRole("button", { name: "Send message" }).click();
    await expect(stranger.getByText("Your message is on its way to the team.")).toBeVisible();
    await visitor.close();
  }

  test("collects what happened, and rings for what is new", async ({ browser }) => {
    await page.goto("/dashboard");
    await expect(page.getByRole("button", { name: /^Notifications, \d+ unread/ })).toBeVisible();
    await notifications().click();
    await expect(page.getByRole("menu")).toContainText(/applied to join the team|shoutout|comment|message/i);
    await page.getByRole("menuitem", { name: "Mark all as read" }).click();
    await expect(page.getByRole("menuitem", { name: "Mark all as read" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();

    await sendMessage(browser, "Bell test");
    await page.reload();
    await expect(page.getByRole("button", { name: "Notifications, 1 unread" })).toBeVisible();
    await notifications().click();
    await page.getByRole("menuitem", { name: /New message from Rowan/ }).click();
    await expect(page).toHaveURL(/\/dashboard\/contact/);
  });

  test("emails you about what you choose", async ({ browser }) => {
    await clearMail();
    await page.goto("/dashboard/account");
    await page.getByLabel("New contact messages").check();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("New contact messages")).toBeChecked();
    await expect(page.getByLabel("New applications")).not.toBeChecked();

    await sendMessage(browser, "Email test");
    const [mail] = await mailTo(EMAIL);
    expect(mail?.subject).toContain("New message from Rowan");
    expect(linkIn(mail!, "/dashboard/contact")).toContain("/dashboard/contact");

    await page.getByLabel("New contact messages").uncheck();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Saved.")).toBeVisible();
  });

  test("tells nobody who is signed out", async ({ browser }) => {
    const visitor = await browser.newContext({ baseURL: BASE_URL });
    expect((await visitor.request.get("/api/dashboard/notifications")).status()).toBe(401);
    await visitor.close();
  });
});

test.describe("listener accounts", () => {
  const LISTENER = "robin@example.com";
  const LISTENER_PASSWORD = "a-long-listener-password";
  let account: BrowserContext;
  let visitor: Page;

  test.beforeAll(async ({ browser }: { browser: Browser }) => {
    account = await browser.newContext({ baseURL: BASE_URL });
    visitor = await account.newPage();
    visitor.on("pageerror", (error) => pageErrors.push(error.message));
  });

  test.afterAll(async () => {
    await account.close();
  });

  async function signIn(password: string) {
    await visitor.goto("/account/sign-in");
    const form = visitor.getByRole("main");
    await form.getByRole("heading", { name: "Welcome back" }).waitFor();
    await form.getByLabel("Email").fill(LISTENER);
    await form.getByLabel("Password").fill(password);
    await form.getByRole("button", { name: "Sign in" }).click();
  }

  test("stay off until the station turns them on", async () => {
    expect((await visitor.request.get("/account/sign-in")).status()).toBe(404);
    expect((await visitor.request.get("/account")).status()).toBe(404);
    await visitor.goto("/");
    await expect(visitor.getByRole("link", { name: "Sign in" })).toHaveCount(0);

    await page.goto("/builder");
    await tool("Features").click();
    await page.getByLabel("Listener accounts").check();
    await publish();
  });

  test("signs up, confirms the address, and keeps listeners out of the dashboard", async () => {
    await clearMail();
    await visitor.goto("/");
    await visitor.getByRole("link", { name: "Sign in" }).click();
    await visitor.getByRole("link", { name: "Create an account" }).click();
    const form = visitor.getByRole("main");
    await form.getByLabel("Your name").fill("Robin");
    await form.getByLabel("Email").fill(LISTENER);
    await form.getByLabel("Password").fill("short");
    await form.getByRole("button", { name: "Create account" }).click();
    expect(await form.getByLabel("Password").evaluate((input: HTMLInputElement) => input.validity.valid)).toBe(false);
    await expect(form).toContainText("You have 5.");
    await form.getByLabel("Password").fill(LISTENER_PASSWORD);
    await expect(form).toContainText("That is long enough.");
    await form.getByRole("button", { name: "Show what you typed" }).click();
    await expect(form.getByLabel("Password")).toHaveAttribute("type", "text");
    await form.getByRole("button", { name: "Hide what you typed" }).click();
    await expect(form.getByLabel("Password")).toHaveAttribute("type", "password");
    await form.getByRole("button", { name: "Create account" }).click();
    await expect(visitor.getByText("Check your inbox to confirm your email.")).toBeVisible();

    await signIn(LISTENER_PASSWORD);
    await expect(visitor.getByText("Confirm your email first.")).toBeVisible();

    const mails = await mailTo(LISTENER, 2);
    await visitor.goto(linkIn(mails.at(-1)!, "/account/verify"));
    await visitor.getByRole("button", { name: "Confirm my email" }).click();
    await expect(visitor.getByText("Your email is confirmed.")).toBeVisible();

    await signIn(LISTENER_PASSWORD);
    await expect(visitor.getByRole("heading", { name: "Hello, Robin" })).toBeVisible();
    const cookie = (await account.cookies()).find((item) => item.name === "auvyra_account");
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax" });

    await visitor.goto("/dashboard");
    await expect(visitor).toHaveURL(/\/login/);
    expect((await visitor.request.get("/api/system/export", { maxRedirects: 0 })).status()).not.toBe(200);
  });

  test("keeps favorites, fills in your name, and hands over your data", async () => {
    await visitor.goto("/shows/late-transit");
    await visitor.getByRole("button", { name: "Save this show" }).click();
    await expect(visitor.getByRole("button", { name: "Saved" })).toHaveAttribute("aria-pressed", "true");
    await visitor.getByRole("button", { name: "Remind me by email" }).click();
    await expect(visitor.getByRole("button", { name: "Reminders on" })).toHaveAttribute("aria-pressed", "true");
    await visitor.reload();
    await expect(visitor.getByRole("button", { name: "Reminders on" })).toHaveAttribute("aria-pressed", "true");
    await expect(visitor.getByRole("button", { name: "Saved" })).toHaveAttribute("aria-pressed", "true");

    await visitor.goto("/");
    await visitor.getByRole("button", { name: /^Like this track/ }).click();
    await expect(visitor.getByRole("button", { name: /^You like this track/ })).toBeVisible();

    await visitor.goto("/account");
    const main = await settledMain(visitor);
    await expect(main).toContainText("Paper Satellites");
    await expect(main).toContainText("Late Transit");

    await visitor.getByRole("button", { name: "Remove Paper Satellites" }).click();
    await expect(main).not.toContainText("Paper Satellites");

    await visitor.goto("/shoutouts");
    await expect(visitor.getByRole("main").getByLabel("Your name")).toHaveValue("Robin");

    const download = await visitor.request.get("/api/account/export");
    const data = (await download.json()) as Record<string, unknown>;
    expect(download.headers()["content-disposition"]).toContain("attachment");
    expect(data).toMatchObject({ account: { name: "Robin", email: LISTENER }, favorites: [expect.objectContaining({ title: "Late Transit" })] });
    expect(JSON.stringify(data)).not.toContain("argon2");

    await visitor.goto("/account");
    await visitor.getByRole("main").getByLabel("Your name").fill("Robin Hart");
    await visitor.getByRole("button", { name: "Save name" }).click();
    await expect(visitor.getByText("Saved.")).toBeVisible();
    await visitor.reload();
    await expect(visitor.getByRole("heading", { name: "Hello, Robin Hart" })).toBeVisible();
  });

  test("fits a phone", async ({ browser }) => {
    const phone = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 390, height: 844 }, storageState: await account.storageState() });
    const mobile = await phone.newPage();
    const overflowing: string[] = [];
    for (const path of ["/account", "/shows/late-transit"]) {
      const problem = await findHorizontalOverflow(mobile, path);
      if (problem) overflowing.push(problem);
    }
    await mobile.goto("/");
    await mobile.getByRole("button", { name: "Open menu" }).click();
    await expect(mobile.getByRole("navigation", { name: "Mobile" }).getByRole("link", { name: "Your account" })).toBeVisible();
    await phone.close();

    const fresh = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 390, height: 844 } });
    const stranger = await fresh.newPage();
    for (const path of ["/account/sign-in", "/account/sign-up", "/account/forgot"]) {
      const problem = await findHorizontalOverflow(stranger, path);
      if (problem) overflowing.push(problem);
    }
    await fresh.close();
    expect(overflowing).toEqual([]);
  });

  test("resets a forgotten password by email, which signs out everywhere", async ({ browser }) => {
    await clearMail();
    const other = await browser.newContext({ baseURL: BASE_URL });
    const stranger = await other.newPage();
    await stranger.goto("/account/sign-in");
    await stranger.getByRole("link", { name: "Forgot your password?" }).click();
    // The sign-in page has an Email box too, so wait for this one.
    await expect(stranger.getByRole("heading", { name: "Forgot your password?" })).toBeVisible();
    await stranger.getByRole("main").getByLabel("Email").fill(LISTENER);
    await stranger.getByRole("button", { name: "Send reset link" }).click();
    await expect(stranger.getByText("If that address has an account, a reset link is on its way.")).toBeVisible();

    const [mail] = await mailTo(LISTENER);
    await stranger.goto(linkIn(mail!, "/account/reset"));
    await stranger.getByLabel("New password").fill("a-different-listener-password");
    await stranger.getByRole("button", { name: "Change password" }).click();
    await expect(stranger.getByText("Password changed. You can sign in now.")).toBeVisible();
    await other.close();

    await visitor.goto("/account");
    await expect(visitor).toHaveURL(/\/account\/sign-in$/);
    await signIn(LISTENER_PASSWORD);
    await expect(visitor.getByText("That email or password is not right.")).toBeVisible();
    await signIn("a-different-listener-password");
    await expect(visitor.getByRole("heading", { name: "Hello, Robin Hart" })).toBeVisible();
  });

  test("lets staff close an account, and listeners delete their own", async () => {
    await page.goto("/dashboard/listeners");
    const main = await settledMain();
    await expect(main).toContainText(LISTENER);
    await expect(main).not.toContainText("Email not confirmed");
    await main.getByRole("button", { name: "Close" }).click();
    await expect(main.getByText("Closed", { exact: true })).toBeVisible();

    await visitor.goto("/account");
    await expect(visitor).toHaveURL(/\/account\/sign-in$/);
    await signIn("a-different-listener-password");
    await expect(visitor.getByText("This account has been closed.")).toBeVisible();

    await main.getByRole("button", { name: "Reopen" }).click();
    await expect(main.getByText("Closed", { exact: true })).toHaveCount(0);
    await signIn("a-different-listener-password");
    await expect(visitor.getByRole("heading", { name: "Hello, Robin Hart" })).toBeVisible();

    const remove = visitor.getByRole("button", { name: "Delete my account" });
    await remove.locator("xpath=ancestor::form").getByLabel("Your password").fill("not-the-password-here");
    await remove.click();
    await expect(visitor.getByText("That password is not right.")).toBeVisible();
    await remove.locator("xpath=ancestor::form").getByLabel("Your password").fill("a-different-listener-password");
    await remove.click();
    await expect(visitor).toHaveURL(/\/$/);
    await visitor.goto("/account");
    await expect(visitor).toHaveURL(/\/account\/sign-in$/);

    await page.reload();
    await expect(await settledMain()).not.toContainText(LISTENER);
  });
});

test.describe("moving a station", () => {
  const input = () => page.getByTestId("import-input");

  async function openImport() {
    await page.goto("/dashboard/system");
    // A change event fired before hydration has no handler to reach.
    await page.waitForFunction(() => Object.keys(document.querySelector('[data-testid="import-input"]') ?? {}).some((key) => key.startsWith("__reactProps")));
  }

  test("packs a station without its secrets", async () => {
    const website = await (await page.request.get("/api/system/export")).text();
    expect(website).not.toContain("rowan@example.com");
    const response = await page.request.get("/api/system/export?scope=everything");
    expect(response.headers()["content-disposition"]).toMatch(/auvyra-everything-[\d-]+\.json/);
    const text = await response.text();
    expect(text).toContain("rowan@example.com");
    for (const secret of ["good-key", "mail-password", "argon2id$v=19$m=19456,t=2,p=1$", EMAIL]) {
      // Listener hashes move with their accounts, and nothing in this run has one left.
      expect(text, secret).not.toContain(secret);
    }
  });

  test("checks a file, brings back what is missing and duplicates nothing", async () => {
    const file = Buffer.from(await (await page.request.get("/api/system/export?scope=everything")).body());
    await page.goto("/news/archive-3");
    await expect(page.getByRole("heading", { name: "Archive 3", level: 1 })).toBeVisible();
    await deleteNews("archive-3");
    expect((await page.request.get("/news/archive-3")).status()).toBe(404);

    await openImport();
    await input().setInputFiles({ name: "nope.json", mimeType: "application/json", buffer: Buffer.from('{"format":"something-else"}') });
    await page.getByRole("button", { name: "Check this file" }).click();
    await expect(page.getByText("That file is not a station export from Auvyra.")).toBeVisible();

    await input().setInputFiles({ name: "station.json", mimeType: "application/json", buffer: file });
    await page.getByRole("button", { name: "Check this file" }).click();
    await page.getByLabel(/Also replace this station/).uncheck();
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await expect(page.getByText("Import finished.")).toBeVisible();
    await expect(page.locator("main")).toContainText(/News posts\s*1 of \d+ added/);
    await expect(page.locator("main")).toContainText(/Pages\s*0 of \d+ added/);

    await page.goto("/news/archive-3");
    await expect(page.getByRole("heading", { name: "Archive 3", level: 1 })).toBeVisible();

    await openImport();
    await input().setInputFiles({ name: "station.json", mimeType: "application/json", buffer: file });
    await page.getByRole("button", { name: "Check this file" }).click();
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await expect(page.locator("main")).toContainText(/News posts\s*0 of \d+ added/);
    await expect(page.locator("main")).toContainText(/Polls, events, listeners and more\s*0 of \d+ added/);
  });

  test("guards the door", async ({ browser }) => {
    const headers = { origin: BASE_URL, "content-type": "application/json" };
    const visitor = await browser.newContext({ baseURL: BASE_URL });
    expect((await visitor.request.post("/api/system/import", { data: "{}", headers })).status()).toBe(401);
    await visitor.close();
    expect((await page.request.post("/api/system/import", { data: "{}" })).status()).toBe(403);
    expect((await page.request.post("/api/system/import", { data: "{}", headers: { ...headers, origin: "https://evil.example" } })).status()).toBe(403);
    expect((await page.request.post("/api/system/import", { data: "{}", headers: { ...headers, origin: "null" } })).status()).toBe(403);
    expect((await page.request.post("/api/system/import", { data: "{}", headers })).status()).toBe(400);
  });
});

test.describe("station extras", () => {
  const MOCK = "http://127.0.0.1:4010";
  const BROWSER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36";

  test("adds a support section with a fundraising goal", async () => {
    await page.goto("/builder");
    await tool("Add").click();
    await page.getByRole("button", { name: "Add Support the station", exact: true }).click();
    await expect(canvas().getByRole("heading", { name: "Support the station" })).toBeVisible();
    await settings().getByLabel("Link address").fill("https://ko-fi.com/example");
    await settings().getByLabel("Raised").fill("120");
    await publish();

    await page.goto("/");
    await expect(page.getByRole("progressbar", { name: "Raised so far this year" })).toHaveAttribute("aria-valuenow", "120");
    await expect(page.getByRole("link", { name: "Donate" })).toHaveAttribute("href", "https://ko-fi.com/example");
    await expect(page.locator("main")).toContainText("£120 of £500");
  });

  test("can turn listening in the mobile app off, and back on", async ({ request }) => {
    expect((await request.get("/api/app/v1/station")).status()).toBe(200);
    await page.goto("/builder");
    await tool("Features").click();
    await page.getByLabel("Listening in the Auvyra mobile app").uncheck();
    await publish();
    for (const path of ["station", "now-playing", "news"]) {
      const response = await request.get(`/api/app/v1/${path}`);
      expect(response.status(), path).toBe(403);
      expect(await response.json()).toMatchObject({ error: "app-off" });
    }
    await page.getByLabel("Listening in the Auvyra mobile app").check();
    await publish();
    expect((await request.get("/api/app/v1/station")).status()).toBe(200);
  });

  test("looks up song details only once turned on, and keeps playing when MusicBrainz can't be reached", async ({ request }) => {
    await page.goto("/dashboard/integrations");
    const card = page.locator("form").filter({ hasText: "Look up song details" });
    await expect(card.getByLabel("Look up song details")).not.toBeChecked();
    await card.getByLabel("Look up song details").check();
    // A Spotify app is checked with Spotify before it's saved (here Spotify can't be reached at all).
    await card.getByLabel("Look songs up on Spotify first").check();
    await expect(card).toContainText("Spotify's developer rules may not allow this for a radio station");
    await card.getByLabel("Client ID").fill("0123456789abcdef0123456789abcdef");
    await card.getByLabel("Client secret").fill("a-spotify-secret");
    await card.getByRole("button", { name: "Save song details" }).click();
    await expect(card).toContainText("Spotify didn't accept that Client ID and secret.");
    await card.getByLabel("Look songs up on Spotify first").uncheck();
    await card.getByRole("button", { name: "Save song details" }).click();
    await expect(card.getByRole("status")).toHaveText("Song details settings saved.");
    expect(await page.content()).not.toContain("a-spotify-secret");
    await page.reload();
    await expect(page.getByRole("heading", { name: "Song details" }).locator("..").getByText("On", { exact: true })).toBeVisible();

    // The test servers point MusicBrainz at a closed port: listeners still get AzuraCast's details.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const player = await request.get("/api/public/player");
      expect(player.status()).toBe(200);
      expect(await player.json()).toMatchObject({ state: "ok", song: { title: "Paper Satellites", artist: "Halcyon Wire", album: "Low Orbit" } });
    }

    await page.locator("form").filter({ hasText: "Look up song details" }).getByLabel("Look up song details").uncheck();
    await page.locator("form").filter({ hasText: "Look up song details" }).getByRole("button", { name: "Save song details" }).click();
    await expect(page.locator("form").filter({ hasText: "Look up song details" }).getByRole("status")).toHaveText("Song details settings saved.");

    // When timed lyrics appear: a typical value until the station sets or measures its own.
    const timing = page.locator("form").filter({ hasText: "Lyrics timing" });
    await expect(timing).toContainText("Not measured yet");
    await timing.getByLabel("Move the words by (seconds)").fill("40");
    await timing.getByRole("button", { name: "Save timing" }).click();
    await expect(timing).toContainText("Between -15 and 15 seconds");
    await timing.getByLabel("Move the words by (seconds)").fill("-2.5");
    await timing.getByRole("button", { name: "Save timing" }).click();
    await expect(timing.getByRole("status")).toHaveText("Lyrics timing saved.");
    const lyricsAnswer = await (await page.request.get("/api/public/lyrics")).json();
    expect(lyricsAnswer.offset).toBe(-2.5);
  });

  test("imports from the dashboard a station is moving from, without doubling up", async () => {
    await page.goto("/dashboard/import");
    await page.getByLabel("A WordPress site").check();
    await page.getByLabel("The site's address").fill("http://127.0.0.1:4010/oldsite");
    await page.getByRole("button", { name: "Check what's there" }).click();
    await expect(page.getByText("Found in WordPress (127.0.0.1:4010)")).toBeVisible();
    const found = page.getByRole("group", { name: "Choose what to import" });
    for (const line of ["1 presenter", "1 show", "1 news story", "1 page"]) await expect(found).toContainText(line);
    await expect(found).toContainText("Harbour Mornings");
    await expect(page.getByLabel(/Copy the picture to this server/)).toBeChecked();
    await page.getByRole("button", { name: "Import", exact: true }).click();
    const imported = page.getByRole("status").filter({ hasText: "1 news story" });
    await expect(imported).toContainText("1 show");
    await expect(imported).toContainText("1 picture copied");

    // The story is on the website, with its picture now served by this station, and WordPress's shortcodes gone.
    await page.goto("/news/storm-mast");
    await expect(page.locator("main")).toContainText("Storm knocks out the old mast – we’re back");
    await expect(page.locator("main")).not.toContainText("[caption");
    await expect(page.locator("main img[alt='The mast']")).toHaveAttribute("src", /\/media\//);
    // The show is on the schedule, three mornings a week, with its host.
    await page.goto("/dashboard/schedule");
    await expect(page.locator("main")).toContainText("Harbour Mornings");
    await page.goto("/dashboard/presenters");
    await expect(page.locator("main")).toContainText("Kit Marlowe");

    // Checking again finds it all already here.
    await page.goto("/dashboard/import");
    await page.getByLabel("A WordPress site").check();
    await page.getByLabel("The site's address").fill("http://127.0.0.1:4010/oldsite");
    await page.getByRole("button", { name: "Check what's there" }).click();
    await expect(page.getByText("1 show (1 already here, so skipped)")).toBeVisible();
    await expect(page.getByRole("button", { name: "Import", exact: true })).toBeDisabled();

    // LibreTime's public schedule.
    await page.getByLabel("LibreTime or Airtime").check();
    await page.getByLabel("LibreTime's address").fill("http://127.0.0.1:4010/libretime");
    await page.getByRole("button", { name: "Check what's there" }).click();
    await expect(page.getByText("Tide Tables")).toBeVisible();
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "1 show" })).toBeVisible();

    // A spreadsheet of subscribers needs the station to confirm they agreed.
    await page.getByLabel("A spreadsheet").check();
    await page.getByLabel("Spreadsheet (CSV)").setInputFiles({ name: "subscribers.csv", mimeType: "text/csv", buffer: Buffer.from("Email,Signed up\nold.listener@example.com,2024-05-01\nnot-an-email,\n") });
    await page.getByRole("button", { name: "Check what's there" }).click();
    await expect(page.getByText("isn't an email address")).toBeVisible();
    await page.getByLabel(/1 newsletter subscriber/).check();
    await expect(page.getByRole("button", { name: "Import", exact: true })).toBeDisabled();
    await page.getByLabel(/These people agreed to get our emails/).check();
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "1 newsletter subscriber" })).toBeVisible();

    // An address that isn't a WordPress site says so, and points to the export file instead.
    await page.getByLabel("A WordPress site").check();
    await page.getByLabel("The site's address").fill("http://127.0.0.1:4010/nowhere");
    await page.getByRole("button", { name: "Check what's there" }).click();
    await expect(page.locator("main").getByRole("alert")).toContainText("WordPress API couldn't be read");
  });

  test("links to Auvyra's Ko-fi from the menu, until the owner hides it", async () => {
    await page.goto("/dashboard");
    const kofi = page.getByRole("navigation", { name: "Dashboard" }).locator("..").getByRole("link", { name: /Support Auvyra on Ko-fi/ });
    await expect(kofi).toHaveAttribute("href", "https://ko-fi.com/skybloxsystemsltd");
    await expect(kofi).toHaveAttribute("target", "_blank");
    // A plain link: nothing from Ko-fi is loaded into the dashboard.
    await expect(page.locator('script[src*="ko-fi"]')).toHaveCount(0);

    await page.goto("/dashboard/system");
    await page.getByRole("button", { name: "Hide the link" }).click();
    await expect(page.getByRole("status").filter({ hasText: "hidden" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("link", { name: /Support Auvyra on Ko-fi/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Show the link" }).click();
    await expect(page.getByRole("status").filter({ hasText: "back in the menu" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("link", { name: /Support Auvyra on Ko-fi/ }).first()).toBeVisible();
  });

  test("sets up the station's Discord bot only with a token Discord accepts", async () => {
    await page.goto("/dashboard/integrations");
    const card = page.locator("form").filter({ hasText: "Turn on the Discord bot" });
    await expect(card.getByLabel("Turn on the Discord bot")).not.toBeChecked();
    // Shows starting and live DJs are posted by default; there's no invite link without a bot yet.
    await expect(card.getByLabel("A show starts")).toBeChecked();
    await expect(card.getByRole("link", { name: "Add to a server" })).toHaveCount(0);

    await card.getByLabel("Turn on the Discord bot").check();
    await card.getByRole("button", { name: "Save Discord bot" }).click();
    await expect(card).toContainText("Paste your bot's token to turn the bot on.");

    await card.getByLabel("Bot token").fill("a-bot-token-for-the-test");
    await card.getByLabel("Channel ID", { exact: true }).fill("not-a-channel");
    await card.getByRole("button", { name: "Save Discord bot" }).click();
    await expect(card).toContainText("Copy Channel ID");

    // The test servers can't reach Discord, so the token can't be checked, and isn't saved.
    await card.getByLabel("Channel ID", { exact: true }).fill("");
    await card.getByRole("button", { name: "Save Discord bot" }).click();
    await expect(card).toContainText("Couldn't reach Discord to check the token");
    await page.reload();
    await expect(page.locator("form").filter({ hasText: "Turn on the Discord bot" }).getByLabel("Turn on the Discord bot")).not.toBeChecked();
    expect(await page.content()).not.toContain("a-bot-token-for-the-test");
  });

  test("opens as a Discord Activity once it's set up, and only Discord can frame it", async ({ request }) => {
    const launch = "/?frame_id=test-frame&instance_id=test-instance&platform=desktop";
    // Before it's set up, Discord's launch says so, and the home page itself is untouched.
    expect(await (await request.get(launch)).text()).toContain("hasn&#x27;t turned on its Discord Activity yet");
    const home = await request.get("/");
    expect(home.headers()["x-frame-options"]).toBe("SAMEORIGIN");
    expect(home.headers()["content-security-policy"]).toContain("frame-ancestors 'self'");

    await page.goto("/dashboard/integrations");
    const card = page.locator("form").filter({ hasText: "Turn on the Discord Activity" });
    await card.getByLabel("Turn on the Discord Activity").check();
    await card.getByLabel("Application ID").fill("not-a-number");
    await card.getByRole("button", { name: "Save Discord Activity" }).click();
    await expect(card).toContainText("Paste the Application ID");
    await card.getByLabel("Application ID").fill("123456789012345678");
    await card.getByLabel("Client secret").fill("a-test-client-secret");
    await card.getByRole("button", { name: "Save Discord Activity" }).click();
    await expect(card.getByRole("status")).toHaveText("Discord Activity settings saved.");
    await page.reload();
    const mappings = page.locator("form").filter({ hasText: "Turn on the Discord Activity" });
    await expect(mappings).toContainText(`/stream${new URL(AZURACAST_URL).host}`);
    await expect(mappings).toContainText(`/${new URL(BASE_URL).host}`);
    await expect(mappings).toContainText("Discord only loads Activities over HTTPS");
    await expect(mappings.getByLabel("Client secret")).toHaveValue("");
    expect(await page.content()).not.toContain("a-test-client-secret");

    const activity = await request.get(launch);
    expect(activity.headers()["x-frame-options"]).toBeUndefined();
    expect(activity.headers()["content-security-policy"]).toContain("frame-ancestors https://discord.com https://*.discord.com https://*.discordsays.com");
    const html = await activity.text();
    expect(html).toContain("Listen to Night Harbor Radio");
    expect(html).not.toContain("a-test-client-secret");
    // The sign-in exchange refuses anything that isn't a Discord code, and never echoes the secret.
    const exchange = await request.post("/api/discord/token", { data: { code: "x" } });
    expect(exchange.status()).toBe(400);
  });

  test("runs a live chat, answered and moderated from the Studio", async ({ browser }) => {
    await page.goto("/builder");
    await tool("Features").click();
    await page.getByLabel("Live chat").check();
    await publish();

    const visitor = await browser.newContext({ baseURL: BASE_URL });
    const listener = await visitor.newPage();
    listener.on("pageerror", (error) => pageErrors.push(error.message));
    await listener.goto("/listen");
    const chat = listener.getByRole("log", { name: "Chat messages" });
    await expect(chat).toContainText("No messages yet", { timeout: 20_000 });
    const form = listener.locator("form", { has: listener.getByLabel("Your message") });
    await form.getByLabel("Your name").fill("Kit");
    await form.getByLabel("Your message").fill("Hello from the harbour!");
    await form.getByRole("button", { name: "Send message" }).click();
    await expect(chat).toContainText("Hello from the harbour!");

    await page.goto("/dashboard/studio");
    const studio = page.getByRole("log", { name: "Chat messages" });
    await expect(studio).toContainText("Hello from the harbour!", { timeout: 20_000 });
    await page.getByLabel("Reply to the chat").fill("Thanks Kit!");
    await page.getByRole("button", { name: "Send reply" }).click();
    await expect(chat).toContainText("Thanks Kit!", { timeout: 20_000 });
    await expect(chat.getByText("Presenter", { exact: true })).toBeVisible();

    await studio.locator("li", { hasText: "Hello from the harbour!" }).getByRole("button", { name: "Mute for a day" }).click();
    await expect(studio).not.toContainText("Hello from the harbour!");
    await form.getByLabel("Your message").fill("Can I come back?");
    await form.getByRole("button", { name: "Send message" }).click();
    await expect(form.getByText("You cannot post in the chat right now.")).toBeVisible();
    await expect(chat).not.toContainText("Hello from the harbour!", { timeout: 20_000 });
    await visitor.close();
  });

  test("announces to a webhook, and tests the connection", async () => {
    await page.goto("/dashboard/integrations");
    await page.getByLabel("Name", { exact: true }).fill("Station feed");
    await page.getByLabel("Sends to").selectOption("json");
    await page.getByLabel("Webhook address").fill(`${AZURACAST_URL}/hook/station`);
    await page.getByRole("button", { name: "Save webhook" }).click();
    await expect(page.getByText("Webhook saved.")).toBeVisible();
    await page.getByRole("button", { name: "Send a test", exact: true }).click();
    await expect(page.getByText("Sent. Check your channel.")).toBeVisible();

    const hooks = (await (await fetch(`${MOCK}/__hooks`)).json()) as { path: string; body: Record<string, unknown> }[];
    expect(hooks.at(-1)).toMatchObject({ path: "/hook/station", body: { event: "test", title: expect.stringContaining("is connected") } });
    await page.reload();
    expect(await page.content()).not.toContain("/hook/station");
    await expect(page.locator("main")).toContainText("Saved and encrypted.");
  });

  test("counts reads of a story without cookies, and ranks them", async ({ browser }) => {
    const visitor = await browser.newContext({ baseURL: BASE_URL, userAgent: BROWSER_AGENT });
    const reader = await visitor.newPage();
    await reader.goto("/news/new-transmitter-online");
    await expect(reader.getByRole("heading", { name: "New Transmitter Online", level: 1 })).toBeVisible();
    await reader.waitForTimeout(500);
    expect((await visitor.cookies()).map((cookie) => cookie.name)).toEqual([]);
    await visitor.close();

    await expect(async () => {
      await page.goto("/dashboard/analytics?range=7d");
      await expect(page.locator("main")).toContainText(/Most read[\s\S]*New Transmitter Online/);
    }).toPass({ timeout: 15_000 });
  });

  test("posts a notice to the team's dashboards", async () => {
    await page.goto("/dashboard/notices");
    await page.getByLabel("Title").fill("Studio closed on Friday");
    await page.getByLabel("Message").fill("Use the backup studio, and lock up after.");
    await page.getByRole("button", { name: "Post notice" }).click();
    await expect(page.getByText("Notice posted.")).toBeVisible();
    await expect(page.locator("main")).toContainText(/Posted notices[\s\S]*Studio closed on Friday/);

    await page.goto("/dashboard");
    const notices = page.getByRole("region", { name: "Team notices" });
    await expect(notices).toContainText("Studio closed on Friday");
    // Whoever posts it is not told about it: the rest of the team is, which the unit tests cover.
    await page.getByRole("button", { name: /^Notifications/ }).click();
    await expect(page.getByRole("menu")).toContainText("created an account");
    await expect(page.getByRole("menu")).not.toContainText("New notice: Studio closed on Friday");
    await page.keyboard.press("Escape");
    await notices.getByRole("button", { name: "Dismiss" }).click();
    await expect(page.getByRole("region", { name: "Team notices" })).toHaveCount(0);
  });
});

test.describe("getting ready to launch", () => {
  const hoursFromNow = (hours: number) =>
    page.evaluate((offset) => {
      const date = new Date(Date.now() + offset * 60 * 60 * 1000);
      return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    }, hours);

  test("dresses the site for Christmas between two dates, and takes it down by itself", async ({ browser }) => {
    await page.goto("/dashboard/seasonal");
    await expect(page.getByRole("status").filter({ hasText: "Off. Your website has its usual look." })).toBeVisible();
    await page.getByLabel("Switch the Christmas theme on").check();
    await page.getByLabel("Snow settled on top of cards").check();
    await page.getByLabel("Show a greeting from the station").check();
    await page.getByLabel("Greeting", { exact: true }).fill("Merry Christmas from Harbor FM");
    await page.getByRole("button", { name: "Save seasonal theme" }).click();
    await expect(page.getByText("Seasonal theme saved.")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "On now, until you switch it off." })).toBeVisible();

    const visitor = await browser.newContext({ baseURL: BASE_URL });
    const stranger = await visitor.newPage();
    await stranger.goto("/");
    const site = stranger.locator("[data-site]");
    await expect(site).toHaveAttribute("data-season", "classic");
    await expect(site).toHaveAttribute("data-season-hat", "");
    await expect(site).toHaveAttribute("data-season-cardsnow", "");
    await expect(stranger.locator("[data-season-snow] span")).toHaveCount(40);
    await expect(stranger.locator("[data-season-lights]")).toBeVisible();
    await expect(stranger.locator("[data-season-banner]")).toContainText("Merry Christmas from Harbor FM");
    expect(["#d42a3c", "#b3122a"]).toContain(await site.evaluate((element) => getComputedStyle(element).getPropertyValue("--primary").trim()));
    // The snow is never in the way of a click.
    expect(await stranger.locator("[data-season-snow]").evaluate((element) => getComputedStyle(element).pointerEvents)).toBe("none");
    await visitor.close();

    // Someone who asked their device for less motion gets no snow at all.
    const calm = await browser.newContext({ baseURL: BASE_URL, reducedMotion: "reduce" });
    const still = await calm.newPage();
    await still.goto("/");
    await expect(still.locator("[data-season-snow]")).toBeHidden();
    await expect(still.locator("[data-season-lights]")).toBeVisible();
    await calm.close();

    // Each part has its own switch.
    await page.getByLabel("Let it snow across the website").uncheck();
    await page.getByLabel("Swap your button and accent colours").uncheck();
    await page.getByLabel("A Santa hat on your logo").uncheck();
    await page.getByRole("button", { name: "Save seasonal theme" }).click();
    await expect(page.getByText("Seasonal theme saved.")).toBeVisible();
    const second = await browser.newContext({ baseURL: BASE_URL });
    const plain = await second.newPage();
    await plain.goto("/");
    await expect(plain.locator("[data-site]")).toHaveAttribute("data-season", "plain");
    await expect(plain.locator("[data-season-snow]")).toHaveCount(0);
    await expect(plain.locator("[data-site][data-season-hat]")).toHaveCount(0);
    await expect(plain.locator("[data-season-lights]")).toBeVisible();

    // Past its end date it is simply gone, with nobody touching it.
    await page.getByLabel("Starts", { exact: true }).fill(await hoursFromNow(-2));
    await page.getByLabel("Ends", { exact: true }).fill(await hoursFromNow(-1));
    await page.getByRole("button", { name: "Save seasonal theme" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Finished" })).toBeVisible();
    await plain.reload();
    await expect(plain.locator("[data-site][data-season]")).toHaveCount(0);
    await expect(plain.locator("[data-season-lights], [data-season-banner]")).toHaveCount(0);
    await second.close();

    await page.getByLabel("Ends", { exact: true }).fill(await hoursFromNow(-3));
    await page.getByRole("button", { name: "Save seasonal theme" }).click();
    await expect(page.getByText("Finish after it starts")).toBeVisible();

    await page.reload();
    await page.getByLabel("Switch the Christmas theme on").uncheck();
    await page.getByRole("button", { name: "Save seasonal theme" }).click();
    await expect(page.getByText("Seasonal theme saved. It is switched off.")).toBeVisible();
  });

  test("shows announcements to visitors or the team only at the times set", async ({ browser }) => {
    await page.goto("/dashboard/announcements");
    await page.getByLabel("Announcement", { exact: true }).fill("Our Christmas schedule is out");
    await page.getByLabel("Link", { exact: true }).fill("javascript:alert(1)");
    await page.getByRole("button", { name: "Add announcement" }).click();
    await expect(page.getByText("Use a path such as /about")).toBeVisible();
    await page.getByLabel("Link", { exact: true }).fill("/schedule");
    await page.getByRole("button", { name: "Add announcement" }).click();
    await expect(page.getByText("Announcement posted.")).toBeVisible();

    await page.getByLabel("Announcement", { exact: true }).fill("Studio closed on Boxing Day");
    await page.getByLabel("Who sees it").selectOption("team");
    await page.getByLabel("Appears", { exact: true }).fill(await hoursFromNow(2));
    await page.getByRole("button", { name: "Add announcement" }).click();
    await expect(page.getByText("Announcement scheduled.")).toBeVisible();

    await page.getByLabel("Announcement", { exact: true }).fill("Rota for the holidays is up");
    await page.getByLabel("Who sees it").selectOption("team");
    await page.getByRole("button", { name: "Add announcement" }).click();
    await expect(page.getByText("Announcement posted.")).toBeVisible();

    const rows = page.locator("main ul li");
    await expect(rows.filter({ hasText: "Studio closed on Boxing Day" })).toContainText("Scheduled");
    await expect(rows.filter({ hasText: "Our Christmas schedule is out" })).toContainText("Showing now");
    // The team's own banner is on every dashboard page; the one for later is not there yet.
    await expect(page.locator("[data-announcement]")).toHaveText("Rota for the holidays is up");

    const visitor = await browser.newContext({ baseURL: BASE_URL });
    const stranger = await visitor.newPage();
    await stranger.goto("/");
    const banner = stranger.locator("[data-announcement]");
    await expect(banner).toHaveCount(1);
    await expect(banner.getByRole("link", { name: "Our Christmas schedule is out" })).toHaveAttribute("href", "/schedule");

    for (const text of ["Our Christmas schedule is out", "Studio closed on Boxing Day", "Rota for the holidays is up"]) {
      const row = rows.filter({ hasText: text });
      await row.getByRole("button", { name: "Delete" }).click();
      await row.getByRole("button", { name: "Delete this announcement?" }).click();
      await expect(rows.filter({ hasText: text })).toHaveCount(0);
    }
    await stranger.reload();
    await expect(stranger.locator("[data-announcement]")).toHaveCount(0);
    await visitor.close();
  });

  test("makes backups on the server, keeps only so many, and hands them over only to the right people", async ({ browser }) => {
    await page.goto("/dashboard/system");
    const card = page.locator("[data-slot=card]").filter({ has: page.getByText("Make a backup every night") });
    await expect(card).toContainText("No backups yet.");
    await card.getByLabel("Make a backup every night").check();
    await card.getByLabel("How many to keep").fill("2");
    await card.getByRole("button", { name: "Save backup settings" }).click();
    await expect(card.getByText("Nightly backups are on.")).toBeVisible();

    const files = card.getByRole("list", { name: "Backups" }).getByRole("listitem");
    for (const expected of [1, 2, 2]) {
      await card.getByRole("button", { name: "Back up now" }).click();
      await expect(card.getByText("Backup made.")).toBeVisible();
      await expect(files).toHaveCount(expected);
      // Names are stamped to the second.
      await page.waitForTimeout(1100);
      await page.reload();
    }

    const href = await files.first().getByRole("link", { name: "Download" }).getAttribute("href");
    expect(href).toMatch(/^\/api\/system\/backups\/auvyra-backup-[A-Za-z0-9]+-\d{8}-\d{6}\.json$/);
    const response = await page.request.get(href!);
    expect(response.status()).toBe(200);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ format: "auvyra-station-export", scope: "everything", media: expect.any(Array) });
    expect(text).toContain("New Transmitter Online");
    for (const secret of ["good-key", "argon2", ENCRYPTION_KEY]) expect(text).not.toContain(secret);

    // Nothing but a real backup of this station can be asked for, and only by someone signed in.
    expect((await page.request.get("/api/system/backups/..%2F..%2F.env")).status()).toBe(404);
    expect((await page.request.get("/api/system/backups/auvyra-backup-other-20260101-000000.json")).status()).toBe(404);
    const visitor = await browser.newContext({ baseURL: BASE_URL });
    const anonymous = await visitor.request.get(href!, { maxRedirects: 0 });
    expect(anonymous.status()).not.toBe(200);
    expect(await anonymous.text()).not.toContain("auvyra-station-export");
    await visitor.close();

    await files.first().getByRole("button", { name: "Delete" }).click();
    await files.first().getByRole("button", { name: "Delete this backup?" }).click();
    await expect(files).toHaveCount(1);
  });

  test("lists what is left to do before launch, ticks things off, and can be hidden", async () => {
    await page.goto("/dashboard");
    const steps = page.getByRole("list", { name: "Launch checklist steps" });
    await expect(page.getByText("Getting ready")).toBeVisible();
    await expect(steps.getByRole("listitem").filter({ hasText: "Connect AzuraCast" })).toContainText("(done)");
    await expect(steps.getByRole("listitem").filter({ hasText: "Switch on nightly backups" })).toContainText("(done)");
    // The test site is served over plain HTTP, and says so.
    await expect(steps.getByRole("listitem").filter({ hasText: "Serve the website over HTTPS" })).toContainText("(to do)");
    await expect(steps.getByRole("link", { name: "Serve the website over HTTPS" })).toHaveAttribute("href", "/dashboard/system");
    const done = Number(await page.getByRole("progressbar", { name: "Launch checklist" }).getAttribute("aria-valuenow"));
    expect(done).toBeGreaterThanOrEqual(2);
    await page.getByRole("button", { name: "Hide for good" }).click();
    await expect(page.getByText("Getting ready")).toHaveCount(0);
    await page.reload();
    await expect(page.getByText("Getting ready")).toHaveCount(0);
  });

  test("maps where people are listening from, and what on, without their addresses", async () => {
    await page.goto("/dashboard/analytics");
    const card = page.locator("[data-slot=card]").filter({ has: page.getByText("Listening right now") });
    await expect(card.getByRole("img", { name: /World map with 2 places/ })).toBeVisible();
    await expect(card.getByRole("region", { name: "Countries" })).toContainText("United Kingdom");
    await expect(card.getByRole("region", { name: "Countries" })).toContainText("United States");
    await expect(card.getByRole("region", { name: "Devices" })).toContainText("Phones and tablets");
    await expect(card.getByRole("region", { name: "Devices" })).toContainText("Radio apps, speakers and players");
    await expect(card).toContainText("3 connected");
    const html = await page.content();
    for (const hidden of ["203.0.113", "198.51.100", "53.8008"]) expect(html).not.toContain(hidden);
  });
});

test.describe("the listener app", () => {
  test("lets owners choose how their station looks in the app, and tells the app", async ({ request }) => {
    // Until someone changes anything, the app is told: everything on, nothing of the station's own.
    const before = (await (await request.get("/api/app/v1/station")).json()) as { app: unknown };
    expect(before.app).toEqual({ accent: "", welcome: "", startIn: "ask", tabs: { schedule: true, news: true }, listen: { recentlyPlayed: true, listenerCount: expect.any(Boolean), visualiser: true }, links: [] });

    await page.goto("/dashboard/app");
    await expect(page.getByRole("img", { name: "Preview of the app" })).toBeVisible();
    await page.locator('input[maxlength="7"]').fill("#22C55E");
    await page.getByLabel("Welcome line").fill("Good evening from the harbour");
    await page.getByLabel("New listeners start in").selectOption("simple");
    await page.getByLabel("News tab").uncheck();
    await page.getByLabel("Visualiser").uncheck();
    // The sketch follows straight away: the welcome line shows, and the News tab has gone.
    const preview = page.getByRole("img", { name: "Preview of the app" });
    await expect(preview).toContainText("Good evening from the harbour");

    await page.getByRole("button", { name: "Add a link" }).click();
    await page.getByLabel("Link 1 icon").selectOption("cart");
    await page.getByLabel("Link 1 label").fill("Shop");
    // A link is only ever a real web address: nothing that could run, or open another app.
    await page.getByLabel("Link 1 address").fill("javascript:alert(1)");
    await page.getByRole("button", { name: "Save app settings" }).click();
    await expect(page.getByText("Use a full address starting with https://")).toBeVisible();
    await page.getByLabel("Link 1 address").fill("https://shop.example.com/");
    await page.getByRole("button", { name: "Save app settings" }).click();
    await expect(page.getByText("App settings saved.")).toBeVisible();
    await expect(preview).toContainText("Shop");

    const after = (await (await request.get("/api/app/v1/station")).json()) as { app: unknown };
    expect(after.app).toEqual({
      accent: "#22C55E",
      welcome: "Good evening from the harbour",
      startIn: "simple",
      tabs: { schedule: true, news: false },
      listen: { recentlyPlayed: true, listenerCount: expect.any(Boolean), visualiser: false },
      links: [{ label: "Shop", url: "https://shop.example.com/", icon: "cart" }],
    });

    // It is kept: the page shows it again after a reload.
    await page.reload();
    await expect(page.getByLabel("Welcome line")).toHaveValue("Good evening from the harbour");
    await expect(page.getByLabel("News tab")).not.toBeChecked();
    await expect(page.getByLabel("Link 1 address")).toHaveValue("https://shop.example.com/");
  });
});

test.describe("going live from the desktop app", () => {
  const mock = async () => (await (await fetch(`${AZURACAST_URL}/__live`)).json()) as { connections: number; bytes: number; refused: number; titles: string[]; streamers: string[] };

  /** A few seconds of a tone as a WAV file, to load on a deck or a jingle pad. */
  async function toneFile(name: string, seconds: number): Promise<string> {
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const rate = 22_050;
    const samples = rate * seconds;
    const wav = Buffer.alloc(44 + samples * 2);
    wav.write("RIFF", 0);
    wav.writeUInt32LE(36 + samples * 2, 4);
    wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(rate, 24);
    wav.writeUInt32LE(rate * 2, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36);
    wav.writeUInt32LE(samples * 2, 40);
    for (let index = 0; index < samples; index += 1) wav.writeInt16LE(Math.round(Math.sin((index / rate) * 2 * Math.PI * 440) * 12_000), 44 + index * 2);
    const path = join(mkdtempSync(join(tmpdir(), "auvyra-tone-")), name);
    writeFileSync(path, wav);
    return path;
  }

  test("is off until an owner switches it on, with the DJ port read from AzuraCast", async () => {
    await page.goto("/dashboard/live");
    await expect(await settledMain()).toContainText("Going live from the app is switched off");
    await page.goto("/desk");
    await expect(page.getByRole("heading", { name: "Going live from the app is switched off" })).toBeVisible();
    expect((await page.request.post("/api/dashboard/live")).status()).toBe(409);

    await page.goto("/dashboard/integrations");
    await page.getByLabel("Let presenters go live from the Auvyra Live app").check();
    await page.getByRole("button", { name: "Use what AzuraCast says: port 4015, mount /" }).click();
    await expect(page.getByLabel("DJ port")).toHaveValue("4015");
    await page.getByLabel("Server", { exact: true }).fill("http://evil.example/");
    await page.getByRole("button", { name: "Save live settings" }).click();
    await expect(page.getByText("Enter an address such as radio.example.com")).toBeVisible();
    await page.getByLabel("Server", { exact: true }).fill("");
    await page.getByRole("button", { name: "Save live settings" }).click();
    await expect(page.getByText("Presenters can now go live from the app.")).toBeVisible();
  });

  test("says plainly when live DJs are switched off in AzuraCast", async () => {
    await fetch(`${AZURACAST_URL}/__live/djs-off`);
    try {
      const refused = await page.request.post("/api/dashboard/live");
      expect(refused.status()).toBe(409);
      expect(((await refused.json()) as { message: string }).message).toMatch(/^Live DJs are switched off for .+ in AzuraCast\. .*Streamers\/DJs/);
      expect((await mock()).streamers).toEqual([]);
    } finally {
      await fetch(`${AZURACAST_URL}/__live/djs-on`);
    }
  });

  test("gives each presenter their own DJ account, and only lets the microphone be used on that one page", async () => {
    await page.goto("/dashboard/live");
    await expect(page.getByRole("link", { name: "Download Auvyra Live for Windows" })).toHaveAttribute("href", "https://auvyra.org/api/live/download");
    await page.getByRole("link", { name: "Look at the desk in this browser" }).click();
    await expect(page).toHaveURL(/\/desk$/);
    // The desk has the window to itself: none of the dashboard's menu comes with it.
    await expect(page.getByRole("region", { name: "Mixer" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Media Library" })).toHaveCount(0);
    // A web browser can show the desk and rehearse on it, but only the app can broadcast.
    await expect(page.getByText("going live needs the Auvyra Live app for Windows or Mac")).toBeVisible();
    await expect(page.getByRole("button", { name: "Go live" })).toBeDisabled();
    expect((await page.request.get("/desk")).headers()["permissions-policy"]).toContain("microphone=(self)");
    expect((await page.request.get("/dashboard")).headers()["permissions-policy"]).toContain("microphone=()");
    await page.goto("/dashboard");

    const first = await page.request.post("/api/dashboard/live");
    expect(first.status()).toBe(200);
    expect(first.headers()["cache-control"]).toBe("no-store");
    const { connection } = (await first.json()) as { connection: { host: string; port: number; mount: string; username: string; password: string; name: string } };
    expect(connection).toMatchObject({ host: "127.0.0.1", port: 4015, mount: "/", name: "Test Owner" });
    expect(connection.username).toMatch(/^auvyra-test-owner-[0-9a-f]{6}$/);
    expect(connection.password.length).toBeGreaterThanOrEqual(32);
    // Asking again gives the same account, not a second one.
    expect(((await (await page.request.post("/api/dashboard/live")).json()) as { connection: unknown }).connection).toEqual(connection);
    expect((await mock()).streamers).toEqual([connection.username]);

    // Another website cannot ask on the presenter's behalf, and a plain link cannot either.
    expect((await page.request.post("/api/dashboard/live", { headers: { Origin: "https://evil.example" } })).status()).toBe(403);
    expect((await page.request.get("/api/dashboard/live")).status()).toBe(405);

    // The password is nowhere in the dashboard, and an owner can take the account away.
    await page.goto("/dashboard/integrations");
    const accounts = page.getByRole("list", { name: "DJ accounts made for the app" });
    await expect(accounts).toContainText(connection.username);
    expect(await page.content()).not.toContain(connection.password);
    await accounts.getByRole("button", { name: "Remove" }).click();
    await accounts.getByRole("button", { name: "Remove this DJ account?" }).click();
    await expect(accounts).toHaveCount(0);
    expect((await mock()).streamers).toEqual([]);
  });

  test("lets presenters use another program with their own details, unless the station says app only", async () => {
    await page.goto("/dashboard/live");
    const card = page.locator("[data-slot=card]").filter({ has: page.getByText("Use another program") });
    await expect(card).toContainText("BUTT, Mixxx");
    await card.getByRole("button", { name: "Show my connection details" }).click();
    const details = card.getByRole("definition");
    await expect(details.nth(0)).toHaveText("127.0.0.1");
    await expect(details.nth(1)).toHaveText("4015");
    await expect(details.nth(3)).toHaveText(/^auvyra-test-owner-[0-9a-f]{6}$/);
    // The password stays hidden until asked for.
    await expect(details.nth(4)).toHaveText("••••••••••••••••");
    await card.getByRole("button", { name: "Show Password" }).click();
    const first = await details.nth(4).innerText();
    expect(first.length).toBeGreaterThanOrEqual(32);
    const username = await details.nth(3).innerText();

    // A new password replaces the account in AzuraCast, so the old one stops working.
    await card.getByRole("button", { name: "Make a new password" }).click();
    await expect(card.getByText("New password made.")).toBeVisible();
    await card.getByRole("button", { name: "Show Password" }).click();
    expect(await details.nth(4).innerText()).not.toBe(first);
    expect(await details.nth(3).innerText()).not.toBe(username);
    expect((await mock()).streamers).toEqual([await details.nth(3).innerText()]);

    // An owner can keep passwords out of sight, so only the app can be used.
    await page.goto("/dashboard/integrations");
    await page.getByLabel("Let presenters use other programs too").uncheck();
    await page.getByRole("button", { name: "Save live settings" }).click();
    await expect(page.getByText("Presenters can now go live from the app.")).toBeVisible();
    await page.goto("/dashboard/live");
    await expect(page.getByText("Use another program")).toHaveCount(0);
    await page.goto("/dashboard/integrations");
    await page.getByLabel("Let presenters use other programs too").check();
    await page.getByRole("button", { name: "Save live settings" }).click();
    await expect(page.getByText("Presenters can now go live from the app.")).toBeVisible();
  });

  test("shows presenters the desk the station chose: its parts, its note and its sound quality", async () => {
    await page.goto("/dashboard/integrations");
    const customise = page.getByRole("group", { name: "Customise the desk" });
    await customise.getByLabel("Decks").uncheck();
    await customise.getByLabel("A second microphone").uncheck();
    await customise.getByLabel("Station panel").uncheck();
    await customise.getByLabel("Sound quality").selectOption("256");
    await customise.getByLabel("A note for presenters").fill("Studio phone: 0113 496 0000");
    await page.getByRole("button", { name: "Save live settings" }).click();
    await expect(page.getByText("Presenters can now go live from the app.")).toBeVisible();

    await page.goto("/desk");
    await expect(page.getByRole("region", { name: "Mixer" })).toBeVisible();
    await expect(page.getByText("Studio phone: 0113 496 0000")).toBeVisible();
    await expect(page.getByRole("region", { name: "Decks" })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Mic 2" })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Deck A" })).toHaveCount(0);
    await expect(page.getByRole("complementary", { name: "Station" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Jingles" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Mic 1" })).toBeVisible();
    await expect(page.getByLabel("Sound quality")).toHaveValue("256");
    await expect(page.getByLabel("Sound quality")).toBeDisabled();

    // Back to a full desk, for the app test that follows.
    await page.goto("/dashboard/integrations");
    await customise.getByLabel("Decks").check();
    await customise.getByLabel("A second microphone").check();
    await customise.getByLabel("Station panel").check();
    await customise.getByLabel("Sound quality").selectOption("0");
    await customise.getByLabel("A note for presenters").fill("");
    await page.getByRole("button", { name: "Save live settings" }).click();
    await expect(page.getByText("Presenters can now go live from the app.")).toBeVisible();
  });

  test("broadcasts from the Auvyra Live app: sign in, go live, and sound reaches the station", async () => {
    // Needs the app, which lives on the Desktop branch: AUVYRA_LIVE_APP is its folder, or
    // AUVYRA_LIVE_EXE is the built program (dist/win-unpacked/Auvyra Live.exe), to test what ships.
    const appFolder = process.env.AUVYRA_LIVE_APP;
    const built = process.env.AUVYRA_LIVE_EXE;
    test.skip(!appFolder && !built, "Set AUVYRA_LIVE_APP to apps/desktop of the Desktop branch to run this");
    test.setTimeout(120_000);
    const { _electron } = await import("@playwright/test");
    const { mkdtempSync, readdirSync, statSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const recordings = mkdtempSync(join(tmpdir(), "auvyra-live-recordings-"));
    const app = await _electron.launch({
      executablePath: built ?? join(appFolder!, "node_modules", "electron", "dist", process.platform === "win32" ? "electron.exe" : "electron"),
      args: built ? [] : [appFolder!],
      // An editor's terminal can set ELECTRON_RUN_AS_NODE, which would start Electron as plain Node.
      env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== "ELECTRON_RUN_AS_NODE")), AUVYRA_LIVE_PROFILE: mkdtempSync(join(tmpdir(), "auvyra-live-")), AUVYRA_LIVE_RECORDINGS: recordings, AUVYRA_LIVE_FAKE_MEDIA: "1", AUVYRA_LIVE_NO_BROWSER: "1" } as Record<string, string>,
    });
    try {
      const desk = await app.firstWindow();
      // A new install asks which station, and refuses an address that is not one.
      await expect(desk.getByRole("heading", { name: "Go live from this computer" })).toBeVisible();
      await desk.getByLabel("Station address").fill(AZURACAST_URL);
      await desk.getByRole("button", { name: "Continue" }).click();
      await expect(desk.getByRole("alert")).toContainText("not an Auvyra station");
      await desk.getByLabel("Station address").fill(BASE_URL);
      await desk.getByRole("button", { name: "Continue" }).click();

      // The station's own sign-in page, then straight to the desk and nowhere else.
      await desk.locator('[name="email"]').fill(EMAIL);
      await desk.locator('[name="password"]').fill("an-even-longer-password");
      await desk.getByRole("button", { name: "Sign in" }).click();
      await expect(desk.getByRole("button", { name: "Go live" })).toBeEnabled({ timeout: 30_000 });
      expect(new URL(desk.url()).pathname).toBe("/desk");
      await expect(desk.getByRole("link", { name: "Media Library" })).toHaveCount(0);
      const lamp = desk.getByRole("status").filter({ hasText: /air|Connecting|Reconnecting|Stopping/ });
      await expect(lamp).toHaveText("Off air");
      const level = (name: string) => async () => Number(await desk.getByRole("meter", { name }).getAttribute("aria-valuenow"));
      // The pretend microphone beeps, so its meter and the master move before anything is sent.
      await expect.poll(level("Mic 1 level"), { timeout: 15_000 }).toBeGreaterThan(-45);
      await expect.poll(level("Master left"), { timeout: 15_000 }).toBeGreaterThan(-45);

      // The cough button: M mutes the microphone, and its channel falls silent.
      await desk.keyboard.press("m");
      await expect(desk.getByRole("button", { name: "Mute Mic 1" })).toHaveAttribute("aria-pressed", "true");
      await expect.poll(level("Mic 1 level"), { timeout: 10_000 }).toBeLessThan(-55);
      await desk.keyboard.press("m");
      await expect(desk.getByRole("button", { name: "Mute Mic 1" })).toHaveAttribute("aria-pressed", "false");

      // A track on deck A, and a jingle on the first pad, played with its key.
      await desk.getByRole("group", { name: "Deck A" }).locator('input[type="file"]').setInputFiles(await toneFile("07 - Night Harbor - Low Tide.wav", 30));
      await desk.getByRole("button", { name: "Play Deck A" }).click();
      await expect(desk.getByRole("button", { name: "Pause Deck A" })).toBeVisible();
      await expect.poll(level("Deck A level"), { timeout: 10_000 }).toBeGreaterThan(-40);
      await desk.getByRole("region", { name: "Jingles" }).locator('input[type="file"]').setInputFiles(await toneFile("station_ident.wav", 20));
      const pad = desk.getByRole("button", { name: /station ident, key 1/ });
      await expect(pad).toHaveAttribute("aria-pressed", "false");
      await desk.keyboard.press("1");
      await expect(pad).toHaveAttribute("aria-pressed", "true");
      await expect.poll(level("Jingles level"), { timeout: 10_000 }).toBeGreaterThan(-40);
      await desk.keyboard.press("1");
      await expect(pad).toHaveAttribute("aria-pressed", "false");

      // On air, with a recording running and the track's name sent to the station.
      await desk.getByRole("button", { name: "Record the show" }).click();
      await expect(desk.getByRole("button", { name: "Stop recording" })).toBeVisible();
      const before = await mock();
      await desk.getByRole("button", { name: "Go live" }).click();
      await expect(lamp).toHaveText("On air", { timeout: 30_000 });
      await expect.poll(async () => (await mock()).bytes - before.bytes, { timeout: 20_000 }).toBeGreaterThan(40_000);
      expect((await mock()).connections).toBe(before.connections + 1);
      await expect.poll(async () => (await mock()).titles, { timeout: 10_000 }).toContain("Night Harbor - Low Tide");
      expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getTitle())).toBe("Auvyra Live · On air");
      if (process.env.AUVYRA_LIVE_SHOT) await desk.screenshot({ path: process.env.AUVYRA_LIVE_SHOT, fullPage: true });

      await desk.getByRole("button", { name: "Stop broadcasting" }).click();
      await expect(lamp).toHaveText("Off air");
      const stopped = (await mock()).bytes;
      await desk.waitForTimeout(1500);
      expect((await mock()).bytes).toBe(stopped);

      await desk.getByRole("button", { name: "Stop recording" }).click();
      await expect(desk.getByText("Recording saved.")).toBeVisible({ timeout: 30_000 });
      const kept = readdirSync(recordings);
      expect(kept).toHaveLength(1);
      expect(kept[0]).toMatch(/^Auvyra Live \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.mp3$/);
      expect(statSync(join(recordings, kept[0]!)).size).toBeGreaterThan(20_000);

      // The window is the desk and nothing else: not the rest of the dashboard, and not another website.
      // Asked through the app itself: the test tool waits for ever on a navigation the app has refused.
      const inWindow = (script: string) => app.evaluate(({ BrowserWindow }, code) => BrowserWindow.getAllWindows()[0]!.webContents.executeJavaScript(code), script);
      for (const elsewhere of ["/dashboard/users", "https://example.com/"]) {
        await inWindow(`void setTimeout(() => (window.location.href = ${JSON.stringify(elsewhere)}), 0)`);
        await new Promise((resolve) => setTimeout(resolve, 1500));
        expect(await inWindow(`[location.href, Boolean(document.querySelector('[aria-label="Mixer"]'))]`)).toEqual([`${BASE_URL}/desk`, true]);
      }
    } finally {
      await app.close();
    }
  });

  test("takes the DJ account away when someone can no longer broadcast", async () => {
    const made = (await (await page.request.post("/api/dashboard/live")).json()) as { connection: { username: string } };
    expect((await mock()).streamers).toContain(made.connection.username);
    await page.goto("/dashboard/integrations");
    await page.getByLabel("Let presenters go live from the Auvyra Live app").uncheck();
    await page.getByRole("button", { name: "Save live settings" }).click();
    await expect(page.getByText("Going live from the app is switched off.")).toBeVisible();
    expect((await page.request.post("/api/dashboard/live")).status()).toBe(409);
    const accounts = page.getByRole("list", { name: "DJ accounts made for the app" });
    await accounts.getByRole("button", { name: "Remove" }).first().click();
    await accounts.getByRole("button", { name: "Remove this DJ account?" }).click();
    await expect.poll(async () => (await mock()).streamers).not.toContain(made.connection.username);
  });
});

test.describe("security", () => {
  /** What an authenticator app shows: RFC 6238, SHA-1, six digits, 30 seconds, some steps from now. */
  function appCode(key: string, stepsAhead = 0): string {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = "";
    for (const character of key.replaceAll(" ", "")) bits += alphabet.indexOf(character).toString(2).padStart(5, "0");
    const secret = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + stepsAhead));
    const digest = createHmac("sha1", secret).update(counter).digest();
    const offset = digest[digest.length - 1]! & 15;
    return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
  }

  // The owner changed their password earlier in the journey.
  const OWNER_PASSWORD = "an-even-longer-password";
  let key = "";
  let recovery: string[] = [];

  async function signInWithPassword() {
    await page.goto("/dashboard");
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByText("Sign out").click();
    await expect(page).toHaveURL(/\/login$/);
    await page.locator('[name="email"]').fill(EMAIL);
    await page.locator('[name="password"]').fill(OWNER_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
  }

  /** Sets two-factor sign-in up the way a person would, wherever the setup is shown. */
  async function setUpWithApp() {
    await page.getByRole("button", { name: "Set up two-factor sign-in" }).click();
    await expect(page.getByRole("img", { name: "QR code for your authenticator app" })).toBeVisible();
    key = await page.getByLabel("Key for your authenticator app").innerText();
    await page.getByLabel("Your password").fill(OWNER_PASSWORD);
    await page.getByLabel("Code from your app").fill("000000");
    await page.getByRole("button", { name: "Turn on" }).click();
    await expect(page.getByText("That code is not right")).toBeVisible();
    await page.getByLabel("Code from your app").fill(appCode(key));
    await page.getByRole("button", { name: "Turn on" }).click();
    const codes = page.getByRole("list", { name: "Recovery codes" }).getByRole("listitem");
    await expect(codes).toHaveCount(10);
    recovery = await codes.allInnerTexts();
  }

  test("turns on two-factor sign-in with an authenticator app", async () => {
    await page.goto("/dashboard/account");
    await expect(page.getByRole("list", { name: "Signed-in devices" })).toContainText("This device");
    await setUpWithApp();
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.locator("main")).toContainText("You have 10 recovery codes left.");
  });

  test("asks for a code after the password, and takes a recovery code once", async () => {
    await signInWithPassword();
    await expect(page).toHaveURL(/\/login\/verify/);
    await page.getByLabel("Authentication code").fill("000000");
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "That code is not right" })).toBeVisible();
    // The setup used this window's code, so the app's next one is what a person would type.
    await page.getByLabel("Authentication code").fill(appCode(key, 1));
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await signInWithPassword();
    await page.getByRole("button", { name: "Use a recovery code" }).click();
    await page.getByLabel("Recovery code").fill(recovery[0]!);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await signInWithPassword();
    await page.getByRole("button", { name: "Use a recovery code" }).click();
    await page.getByLabel("Recovery code").fill(recovery[0]!);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "That code is not right" })).toBeVisible();
    await page.getByLabel("Recovery code").fill(recovery[1]!);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    // Without the right password first, the code page has nothing to offer.
    const guest = await page.context().browser()!.newContext({ baseURL: BASE_URL });
    const stranger = await guest.newPage();
    await stranger.goto("/login/verify");
    await expect(stranger).toHaveURL(/\/login$/);
    await guest.close();
  });

  test("lets an owner require it for the team, and sends anyone without it to set it up", async () => {
    await page.goto("/dashboard/system");
    const checks = page.getByRole("list", { name: "Security checks" });
    await expect(checks).toContainText("Everyone on the team uses two-factor sign-in");
    await page.getByLabel("Require two-factor sign-in for everyone on the team").check();
    await page.getByRole("button", { name: "Save security settings" }).click();
    await expect(checks).toContainText("Two-factor sign-in is required for everyone");

    await page.goto("/dashboard/users");
    await expect(page.locator("main")).toContainText("Two-factor");

    // As if the owner had never set it up: the dashboard waits until they do.
    await clearTwoFactor();
    await page.goto("/dashboard/news");
    await expect(page).toHaveURL(/\/login\/setup-two-factor$/);
    await setUpWithApp();
    await page.getByRole("button", { name: "Continue to the dashboard" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto("/dashboard/system");
    await page.getByLabel("Require two-factor sign-in for everyone on the team").uncheck();
    await page.getByRole("button", { name: "Save security settings" }).click();
    await expect(page.getByRole("list", { name: "Security checks" })).toContainText("Two-factor sign-in is optional for the team");
  });

  test("turns it off with the password and a code", async () => {
    await page.goto("/dashboard/account");
    await page.getByRole("button", { name: "Turn off", exact: true }).click();
    await page.getByLabel("Your password").fill(OWNER_PASSWORD);
    await page.getByLabel("Code from your app").fill(recovery[2]!);
    await page.getByRole("button", { name: "Turn off two-factor sign-in" }).click();
    await expect(page.getByRole("button", { name: "Set up two-factor sign-in" })).toBeVisible();

    await signInWithPassword();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  // Last, because it gives the owner a new password and ends their sessions.
  test("recovers a locked-out owner with the setup token from the server", async () => {
    const guest = await page.context().browser()!.newContext({ baseURL: BASE_URL });
    const stranger = await guest.newPage();
    await stranger.goto("/login");
    await stranger.getByRole("link", { name: "Recover the owner account" }).click();
    await stranger.getByLabel("Setup token").fill("not-the-setup-token");
    await stranger.getByLabel("Owner email").fill(EMAIL);
    await stranger.getByRole("button", { name: "Recover account" }).click();
    await expect(stranger.getByRole("alert").filter({ hasText: "That setup token is not correct." })).toBeVisible();

    await stranger.getByLabel("Setup token").fill(SETUP_TOKEN);
    await stranger.getByRole("button", { name: "Recover account" }).click();
    const temporary = await stranger.getByTestId("temporary-password").innerText();
    await stranger.getByRole("link", { name: "Sign in" }).click();
    await stranger.locator('[name="email"]').fill(EMAIL);
    await stranger.locator('[name="password"]').fill(temporary);
    await stranger.getByRole("button", { name: "Sign in" }).click();
    await expect(stranger).toHaveURL(/\/dashboard$/);
    await guest.close();

    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });
});

test("captures the community pages and builder tools when asked", async () => {
  const directory = process.env.E2E_SCREENSHOTS;
  test.skip(!directory, "Set E2E_SCREENSHOTS to a folder");
  const pages = {
    home: "/",
    polls: "/polls",
    competitions: "/competitions",
    events: "/events",
    event: "/events/harbor-street-party",
    shoutouts: "/shoutouts",
    podcasts: "/podcasts",
    search: "/search?q=late",
    show: "/shows/late-transit",
    "charts-played": "/charts?view=played",
    "contact-info": "/contact",
    "news-post-comments": "/news/new-transmitter-online",
    studio: "/dashboard/studio",
    moderation: "/dashboard/shoutouts?status=approved",
    "dash-polls": "/dashboard/polls",
    "dash-competitions": "/dashboard/competitions",
    analytics: "/dashboard/analytics?range=7d",
  };
  for (const [name, target] of Object.entries(pages)) {
    await page.goto(target);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${directory}/new-${name}.png`, fullPage: true });
  }
  await page.goto("/builder");
  for (const name of ["Add", "Menu", "Design", "Starters", "Extras", "History"]) {
    await tool(name).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${directory}/new-builder-${name.toLowerCase()}.png` });
  }
});

test("the whole journey produced no browser errors", async () => {
  expect([...new Set(pageErrors)]).toEqual([]);
});

import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import { BASE_URL, databaseUrl, engine, ENCRYPTION_KEY, EXTERNAL_BASE_URL, MAIL_API_PORT, PORT, SETUP_TOKEN, UPDATES_DIR } from "./environment";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.join(here, "../apps/web");

/** Runs the production build, so run `pnpm build` first. */
function stationServer(port: number) {
  return {
    command: `node node_modules/next/dist/bin/next start -p ${port}`,
    cwd: web,
    // A port check, not a URL: the first request must not arrive before the database reset.
    port,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      DATABASE_PROVIDER: engine,
      DATABASE_URL: databaseUrl(),
      ENCRYPTION_KEY,
      SETUP_TOKEN,
      APP_URL: `http://localhost:${port}`,
      // The sampler would connect before the database is reset. Tests add their own readings.
      DISABLE_LISTENER_SAMPLER: "true",
      AZURACAST_ALLOW_PRIVATE_NETWORKS: "true",
      // Get help sends here, a stand-in for auvyra.org's support inbox.
      AUVYRA_SUPPORT_URL: "http://127.0.0.1:4040/api/support",
      // Updates come from the same stand-in, and the tests play the updater's part in this folder.
      AUVYRA_UPDATES_URL: "http://127.0.0.1:4040/api/updates",
      // The root .env is read too, and a developer's machine may turn automatic updates off there.
      AUVYRA_AUTO_UPDATES: "true",
      // Empty, so the build shows what build.json says, whatever the root .env says.
      AUVYRA_CHANNEL: "",
      UPDATES_DIR,
      // Song details never reach the real MusicBrainz from tests: a closed port, so lookups fail quietly.
      MUSICBRAINZ_API_URL: "http://127.0.0.1:9/ws/2",
      COVER_ART_ARCHIVE_URL: "http://127.0.0.1:9",
      SPOTIFY_ACCOUNTS_URL: "http://127.0.0.1:9",
      SPOTIFY_API_URL: "http://127.0.0.1:9/v1",
      // Lyrics never come from the real LRCLIB in tests either.
      LRCLIB_API_URL: "http://127.0.0.1:9/api",
      // The Discord bot checks tokens with Discord; in tests it can't reach it.
      DISCORD_API_URL: "http://127.0.0.1:9/api/v10",
    },
  };
}


export default defineConfig({
  testDir: here,
  timeout: 180_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  globalSetup: path.join(here, "global-setup.ts"),
  use: {
    baseURL: BASE_URL,
    channel: process.env.E2E_CHANNEL || undefined,
    timezoneId: "Europe/London",
    viewport: { width: 1440, height: 950 },
    launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] },
    actionTimeout: 15_000,
  },
  webServer: [
    // Never reuse a server: a stale mock would feed the suite old data without any error.
    { command: "node mock-azuracast.mjs", cwd: here, port: 4010, reuseExistingServer: false },
    { command: "node mock-smtp.mjs", cwd: here, port: MAIL_API_PORT, reuseExistingServer: false },
    { command: "node mock-support.mjs", cwd: here, port: 4040, reuseExistingServer: false },
    ...(EXTERNAL_BASE_URL ? [] : [stationServer(PORT)]),
  ],
  metadata: { engine },
});

import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const monorepoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

// Next only looks for .env inside apps/web, but Auvyra keeps a single file at the
// repository root. Variables already set in the environment take precedence.
try {
  process.loadEnvFile(path.join(monorepoRoot, ".env"));
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  // Browsers only act on this over HTTPS, so a site still on plain http is unaffected. No subdomains,
  // because a station's other subdomains may not be on HTTPS.
  { key: "Strict-Transport-Security", value: "max-age=15552000" },
  // Another site's window cannot reach into ours through window.opener.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
];

const policy = (frameAncestors: string) => ({ key: "Content-Security-Policy", value: `frame-ancestors ${frameAncestors}; base-uri 'self'; object-src 'none'; form-action 'self'` });

/** The public site frames itself for the Site Builder preview, and /embed is made for other sites. */
const sameOrigin = [{ key: "X-Frame-Options", value: "SAMEORIGIN" }, policy("'self'")];
/** Discord shows an Activity in its own frame, served from discordsays.com. */
const discord = [policy("https://discord.com https://*.discord.com https://*.discordsays.com")];
const nowhere = [{ key: "X-Frame-Options", value: "DENY" }, policy("'none'")];

const config: NextConfig = {
  // Docker only: copying pnpm's symlinks needs elevated rights on Windows.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  outputFileTracingRoot: monorepoRoot,
  turbopack: { root: monorepoRoot },
  transpilePackages: ["@auvyra/azuracast", "@auvyra/config", "@auvyra/database", "@auvyra/ui"],
  serverExternalPackages: ["@node-rs/argon2", "mongodb", "mysql2", "nodemailer", "postgres", "undici", "discord.js", "@discordjs/voice", "@snazzah/davey", "prism-media"],
  poweredByHeader: false,
  // Slightly over the 10 MB image limit, so the size check can give a clear message.
  experimental: { serverActions: { bodySizeLimit: "11mb" } },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The home page can be framed only by Discord, and only when Discord opens it as the Activity:
      // with all three of its launch parameters, as the proxy checks before showing the Activity.
      // Missing any one of them, it's the ordinary home page, which nobody else may frame.
      ...["frame_id", "instance_id", "platform"].map((key) => ({ source: "/", missing: [{ type: "query" as const, key }], headers: sameOrigin })),
      { source: "/", has: ["frame_id", "instance_id", "platform"].map((key) => ({ type: "query" as const, key })), headers: discord },
      { source: "/((?!embed$|discord-activity$).+)", headers: sameOrigin },
      { source: "/discord-activity", headers: discord },
      { source: "/embed", headers: [policy("*")] },
      ...["/dashboard/:path*", "/builder", "/login", "/login/:path*", "/setup/:path*"].map((source) => ({ source, headers: nowhere })),
      // The one page that may listen: the broadcast desk needs a microphone and, in the app, the computer's sound.
      { source: "/desk", headers: [...nowhere, { key: "Permissions-Policy", value: "camera=(), microphone=(self), display-capture=(self), geolocation=(), payment=(), usb=()" }] },
    ];
  },
};

export default config;

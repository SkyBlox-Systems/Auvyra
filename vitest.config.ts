import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./apps/web", import.meta.url)),
      "server-only": fileURLToPath(new URL("./apps/web/test/server-only-stub.ts", import.meta.url)),
    },
  },
  test: {
    include: ["packages/**/src/**/*.test.ts", "apps/**/*.test.{ts,tsx}"],
    exclude: ["**/node_modules/**", "**/.next/**"],
    testTimeout: 15_000,
    hookTimeout: 120_000,
  },
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDatabase } from "../../index";
import type { DatabaseAdapter } from "../../interfaces/adapter";
import { describeDatabaseContract } from "../../repositories/contract-suite";
import { createSqlAdapter } from "./index";
import { createSqliteDriver, sqlitePath } from "./sqlite-driver";
import { tables } from "./tables";

const folder = mkdtempSync(path.join(tmpdir(), "auvyra-sqlite-"));
const secret = "s3cret-path";
let adapter: DatabaseAdapter;
let admin: ReturnType<typeof createSqliteDriver>;

describeDatabaseContract("sqlite", {
  unreachableSecret: secret,

  async setup() {
    const url = `file:${path.join(folder, "nested", "contract.sqlite")}`;
    adapter = await createDatabase({ provider: "sqlite", url });
    await adapter.connect();
    await adapter.initialize();
    admin = createSqliteDriver({ url });
    await admin.connect();
    return adapter;
  },

  async reset() {
    for (const table of Object.values(tables)) await admin.run(`DELETE FROM "${table.name}"`);
  },

  async teardown() {
    await adapter.disconnect();
    await admin.close();
    rmSync(folder, { recursive: true, force: true });
  },

  async unreachable() {
    // A file cannot be a folder, so this path can never open.
    return createSqlAdapter("sqlite", createSqliteDriver({ url: `file:${path.join(import.meta.filename, secret, "x.sqlite")}` }));
  },
});

describe("sqlite addresses", () => {
  it.each([
    ["file:/data/auvyra.sqlite", "/data/auvyra.sqlite"],
    ["file:///data/auvyra.sqlite", "/data/auvyra.sqlite"],
    ["sqlite:/data/auvyra.sqlite", "/data/auvyra.sqlite"],
    ["sqlite:///data/auvyra.sqlite", "/data/auvyra.sqlite"],
    ["./data/auvyra.sqlite", "./data/auvyra.sqlite"],
    [":memory:", ":memory:"],
  ])("reads %s", (url, expected) => {
    expect(sqlitePath(url)).toBe(expected);
  });
});

import { describe, expect, it } from "vitest";
import { createDatabase, DATABASE_ENGINES, UnsupportedProviderError } from "./index";

describe("createDatabase", () => {
  it("opens every supported engine without connecting yet", async () => {
    for (const engine of DATABASE_ENGINES) expect(engine.status).toBe("supported");
    expect((await createDatabase({ provider: "sqlite", url: ":memory:" })).provider).toBe("sqlite");
    const mysql = await createDatabase({ provider: "mysql", url: "mysql://user:pass@127.0.0.1:1/auvyra" });
    expect(mysql.provider).toBe("mysql");
    await mysql.disconnect();
  });

  it("names the supported providers for an unknown engine", async () => {
    const failure = createDatabase({ provider: "oracle", url: "unused" });
    await expect(failure).rejects.toBeInstanceOf(UnsupportedProviderError);
    await expect(failure).rejects.toThrow(/Unknown DATABASE_PROVIDER "oracle".*mongodb, postgresql, mysql, mariadb, sqlite/);
  });

  it.each(["mysql", "mariadb"])("does not echo a malformed %s connection string", async (provider) => {
    const failure = await createDatabase({ provider, url: "mysql//user:hunter2@" }).catch((error: unknown) => error as Error);
    expect((failure as Error).name).toBe("DatabaseConnectionError");
    expect(JSON.stringify(failure, Object.getOwnPropertyNames(failure))).not.toContain("hunter2");
  });
});

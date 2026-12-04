import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, EnvironmentError, parseServerEnv, redactCredentials } from "./index";

const key = "ab".repeat(32);
const otherKey = "cd".repeat(32);

describe("secret encryption", () => {
  it("round-trips and never stores the plaintext", () => {
    const sealed = encryptSecret("super-secret-key", key, "integration:1");
    expect(sealed).not.toContain("super-secret-key");
    expect(decryptSecret(sealed, key, "integration:1")).toBe("super-secret-key");
  });

  it("uses a fresh IV for every encryption", () => {
    expect(encryptSecret("x", key, "c")).not.toBe(encryptSecret("x", key, "c"));
  });

  it("rejects the wrong key, the wrong context and tampered data", () => {
    const sealed = encryptSecret("value", key, "integration:1");
    expect(() => decryptSecret(sealed, otherKey, "integration:1")).toThrow();
    expect(() => decryptSecret(sealed, key, "integration:2")).toThrow();
    const parts = sealed.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decryptSecret(parts.join("."), key, "integration:1")).toThrow();
    expect(() => decryptSecret("garbage", key, "integration:1")).toThrow(/format/);
    // A shortened tag would be checked less strictly, and a different IV length isn't one this wrote.
    const shortTag = sealed.split(".");
    shortTag[2] = Buffer.from(shortTag[2]!, "base64url").subarray(0, 4).toString("base64url");
    expect(() => decryptSecret(shortTag.join("."), key, "integration:1")).toThrow(/format/);
    const longIv = sealed.split(".");
    longIv[1] = Buffer.alloc(16).toString("base64url");
    expect(() => decryptSecret(longIv.join("."), key, "integration:1")).toThrow(/format/);
  });
});

describe("environment parsing", () => {
  const valid = {
    DATABASE_URL: "mongodb://localhost:27017/auvyra",
    ENCRYPTION_KEY: key,
    SETUP_TOKEN: "t".repeat(32),
  };

  it("applies defaults", () => {
    const env = parseServerEnv(valid);
    expect(env.DATABASE_PROVIDER).toBe("mongodb");
    expect(env.AZURACAST_ALLOW_PRIVATE_NETWORKS).toBe(false);
    expect(env.APP_URL).toBe("http://localhost:3000");
  });

  it("reports the variable name but never the rejected value", () => {
    try {
      parseServerEnv({ ...valid, ENCRYPTION_KEY: "hunter2-is-not-a-key" });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(EnvironmentError);
      expect((error as Error).message).toContain("ENCRYPTION_KEY");
      expect((error as Error).message).not.toContain("hunter2");
    }
  });
});

describe("redactCredentials", () => {
  it("removes credentials from connection strings", () => {
    expect(redactCredentials("failed: mongodb://root:p4ss@db:27017/auvyra timed out")).toBe(
      "failed: mongodb://***@db:27017/auvyra timed out",
    );
  });

  it("leaves credential-free strings alone", () => {
    expect(redactCredentials("mongodb://db:27017/auvyra")).toBe("mongodb://db:27017/auvyra");
  });
});

import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, matchTotp, otpauthUri, timeStep, totpAt } from "./totp";

// RFC 6238, appendix B: the SHA-1 secret "12345678901234567890".
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));

describe("authenticator codes", () => {
  it("matches the RFC 6238 test values", () => {
    expect(RFC_SECRET).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    const cases: [number, string][] = [
      [59, "287082"],
      [1111111109, "081804"],
      [1111111111, "050471"],
      [1234567890, "005924"],
      [2000000000, "279037"],
      [20000000000, "353130"],
    ];
    for (const [seconds, code] of cases) expect(totpAt(RFC_SECRET, timeStep(seconds * 1000))).toBe(code);
  });

  it("round-trips keys, and reads them as people type them", () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(secret))).toBe(secret);
    expect(base32Decode("gezd gnbv-gy3t qojq").equals(base32Decode("GEZDGNBVGY3TQOJQ"))).toBe(true);
    expect(() => base32Decode("not base32!")).toThrow();
  });

  it("allows a little clock drift, and never the same code twice", () => {
    const now = 1_800_000_000_000;
    const step = timeStep(now);
    const secret = generateTotpSecret();
    expect(matchTotp(secret, totpAt(secret, step), now)).toBe(step);
    expect(matchTotp(secret, totpAt(secret, step - 1), now)).toBe(step - 1);
    expect(matchTotp(secret, totpAt(secret, step + 1), now)).toBe(step + 1);
    expect(matchTotp(secret, totpAt(secret, step - 2), now)).toBeNull();
    expect(matchTotp(secret, totpAt(secret, step), now, step)).toBeNull();
    expect(matchTotp(secret, ` ${totpAt(secret, step).slice(0, 3)} ${totpAt(secret, step).slice(3)} `, now)).toBe(step);
    expect(matchTotp(secret, "12345", now)).toBeNull();
    expect(matchTotp(secret, "abcdef", now)).toBeNull();
  });

  it("makes a link authenticator apps understand", () => {
    const uri = otpauthUri({ issuer: "Night Harbor FM", account: "sam@example.com", secret: "ABCD" });
    expect(uri).toMatch(/^otpauth:\/\/totp\/Night%20Harbor%20FM%3Asam%40example\.com\?/);
    const query = new URL(uri.replace("otpauth://totp/", "https://x/")).searchParams;
    expect(Object.fromEntries(query)).toEqual({ secret: "ABCD", issuer: "Night Harbor FM", algorithm: "SHA1", digits: "6", period: "30" });
  });

  it("makes readable recovery codes, and matches them however they are typed", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[a-km-np-z2-9]{5}-[a-km-np-z2-9]{5}$/);
    const key = "ab".repeat(32);
    expect(hashRecoveryCode(codes[0]!, key, "user-1")).toBe(hashRecoveryCode(` ${codes[0]!.toUpperCase().replace("-", " ")} `, key, "user-1"));
    expect(hashRecoveryCode(codes[0]!, key, "user-1")).not.toBe(hashRecoveryCode(codes[1]!, key, "user-1"));
    // Another account, or another server's key, gives a different digest for the same code.
    expect(hashRecoveryCode(codes[0]!, key, "user-1")).not.toBe(hashRecoveryCode(codes[0]!, key, "user-2"));
    expect(hashRecoveryCode(codes[0]!, key, "user-1")).not.toBe(hashRecoveryCode(codes[0]!, "cd".repeat(32), "user-1"));
  });
});

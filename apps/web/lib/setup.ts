import { createHash, timingSafeEqual } from "node:crypto";
import { decryptSecret, encryptSecret, type ServerEnv } from "@auvyra/config";
import { DATABASE_ENGINES, type DatabaseAdapter } from "@auvyra/database";

export const SETUP_COMPLETE_KEY = "setup.completed";

export function tokensMatch(submitted: string, expected: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(submitted), digest(expected));
}

export async function isSetupComplete(db: DatabaseAdapter): Promise<boolean> {
  return (await db.settings.get("global", SETUP_COMPLETE_KEY))?.value === true;
}

export interface SystemCheck {
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface SystemReport {
  system: SystemCheck[];
  database: SystemCheck[];
  ready: boolean;
}

const MINIMUM_NODE: [number, number] = [22, 19];

/** Everything here is safe to show the person installing: no paths, URLs or credentials. */
export async function runSystemChecks(db: DatabaseAdapter, env: ServerEnv, nodeVersion = process.versions.node): Promise<SystemReport> {
  const [major = 0, minor = 0] = nodeVersion.split(".").map(Number);
  const nodeOk = major > MINIMUM_NODE[0] || (major === MINIMUM_NODE[0] && minor >= MINIMUM_NODE[1]);

  let encryptionOk = false;
  try {
    encryptionOk = decryptSecret(encryptSecret("check", env.ENCRYPTION_KEY, "setup"), env.ENCRYPTION_KEY, "setup") === "check";
  } catch {
    encryptionOk = false;
  }

  const appUrl = new URL(env.APP_URL);
  const isLocal = ["localhost", "127.0.0.1"].includes(appUrl.hostname);
  const httpsOk = appUrl.protocol === "https:" || isLocal;

  const system: SystemCheck[] = [
    { label: "Node.js", status: nodeOk ? "pass" : "fail", detail: nodeOk ? `Version ${nodeVersion}` : `Version ${nodeVersion}. Auvyra needs 22.19 or newer.` },
    { label: "Secret encryption", status: encryptionOk ? "pass" : "fail", detail: encryptionOk ? "Working" : "ENCRYPTION_KEY could not encrypt and decrypt." },
    {
      label: "Public address",
      status: httpsOk ? "pass" : "warn",
      detail: httpsOk
        ? appUrl.protocol === "https:" ? "HTTPS, with secure cookies" : "Local address"
        : "APP_URL is not HTTPS. Use HTTPS before going live.",
    },
  ];

  const health = await db.ping();
  let writable = false;
  try {
    await db.settings.set("system", "setup-check", true);
    writable = (await db.settings.get("system", "setup-check"))?.value === true;
    await db.settings.delete("system", "setup-check");
  } catch {
    writable = false;
  }

  const label = DATABASE_ENGINES.find((engine) => engine.provider === db.provider)?.label ?? db.provider;
  const database: SystemCheck[] = [
    {
      label: "Connection",
      status: health.ok ? "pass" : "fail",
      detail: health.ok ? `${label} ${health.serverVersion ?? ""}, ${health.latencyMs} ms`.trim() : `Could not reach ${label}.`,
    },
    { label: "Read and write", status: writable ? "pass" : "fail", detail: writable ? "Working" : "Could not write a test record." },
  ];

  return {
    system,
    database,
    ready: [...system, ...database].every((check) => check.status !== "fail"),
  };
}

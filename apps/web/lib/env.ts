import "server-only";
import { parseServerEnv, type ServerEnv } from "@auvyra/config";

let cached: ServerEnv | undefined;

export function getEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}

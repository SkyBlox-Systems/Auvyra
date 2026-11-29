import { resetDatabase } from "./database";
import { EXTERNAL_BASE_URL } from "./environment";

export default async function globalSetup() {
  // A running server has already migrated its database, so it must start empty instead.
  if (!EXTERNAL_BASE_URL) await resetDatabase();
}

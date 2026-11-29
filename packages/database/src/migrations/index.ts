import type { Migration } from "../interfaces/adapter";

export interface MigrationLedger {
  appliedIds(): Promise<Set<string>>;
  markApplied(id: string): Promise<void>;
}

/** Runs pending migrations in id order. Each adapter supplies its own list and ledger. */
export async function runMigrations<Context>(
  migrations: Migration<Context>[],
  context: Context,
  ledger: MigrationLedger,
): Promise<string[]> {
  const applied = await ledger.appliedIds();
  const pending = migrations
    .filter((migration) => !applied.has(migration.id))
    .toSorted((a, b) => a.id.localeCompare(b.id));
  for (const migration of pending) {
    await migration.up(context);
    await ledger.markApplied(migration.id);
  }
  return pending.map((migration) => migration.id);
}

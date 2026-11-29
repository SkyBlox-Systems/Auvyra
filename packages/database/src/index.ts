import { UnsupportedProviderError } from "./errors";
import { DATABASE_ENGINES, type DatabaseAdapter } from "./interfaces/adapter";

export * from "./errors";
export * from "./interfaces/adapter";
export * from "./interfaces/repositories";
export * from "./schedule";
export * from "./schemas";

export interface DatabaseConfig {
  provider: string;
  url: string;
}

/**
 * Builds the adapter named by `DATABASE_PROVIDER`. Adapters load on demand, so
 * an installation only ever loads the driver for the engine it uses.
 */
export async function createDatabase({ provider, url }: DatabaseConfig): Promise<DatabaseAdapter> {
  const engine = DATABASE_ENGINES.find((candidate) => candidate.provider === provider);
  const available = DATABASE_ENGINES.filter((candidate) => candidate.status === "supported")
    .map((candidate) => candidate.provider)
    .join(", ");

  if (!engine) {
    throw new UnsupportedProviderError(
      `Unknown DATABASE_PROVIDER "${provider}". Supported providers: ${available}.`,
    );
  }

  switch (engine.provider) {
    case "mongodb": {
      const { createMongoAdapter } = await import("./adapters/mongodb");
      return createMongoAdapter({ url });
    }
    case "postgresql": {
      const { createPostgresAdapter } = await import("./adapters/postgresql");
      return createPostgresAdapter({ url });
    }
    case "mysql":
    case "mariadb": {
      const [{ createSqlAdapter }, { createMysqlDriver }] = await Promise.all([import("./adapters/sql"), import("./adapters/sql/mysql-driver")]);
      return createSqlAdapter(engine.provider, createMysqlDriver({ url, label: engine.label }));
    }
    case "sqlite": {
      const [{ createSqlAdapter }, { createSqliteDriver }] = await Promise.all([import("./adapters/sql"), import("./adapters/sql/sqlite-driver")]);
      return createSqlAdapter(engine.provider, createSqliteDriver({ url }));
    }
  }
}

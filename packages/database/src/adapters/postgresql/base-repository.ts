import { randomUUID } from "node:crypto";
import { eq, type SQL } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { AnyPgColumn, AnyPgTable } from "drizzle-orm/pg-core";
import type { z } from "zod";
import { ConflictError, NotFoundError } from "../../errors";
import type { Paginated } from "../../interfaces/repositories";
import { normalizePage, toPaginated } from "../../repositories/pagination";
import { idSchema, type PageQuery } from "../../schemas";

export type Database = PostgresJsDatabase<Record<string, never>>;

const UNIQUE_VIOLATION = "23505";

/** `%`, `_` and `\` are wildcards in LIKE, and searches are plain text. */
export const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&");

interface DriverError {
  code?: string;
  detail?: string;
}

/** Drizzle wraps driver errors, so the Postgres error may sit one level down. */
function driverError(error: unknown): DriverError | undefined {
  const candidates = [error, (error as { cause?: unknown } | null)?.cause];
  return candidates.find((candidate) => (candidate as DriverError | undefined)?.code === UNIQUE_VIOLATION) as
    | DriverError
    | undefined;
}

/** Rewrites 23505 into a `ConflictError`, keeping column names but never the values in `detail`. */
export async function guardUnique<T>(entity: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const unique = driverError(error);
    if (!unique) throw error;
    const columns = /^Key \(([^)]+)\)=/.exec(unique.detail ?? "")?.[1]?.split(", ") ?? [];
    throw new ConflictError(entity, columns);
  }
}

type Table = AnyPgTable & { id: AnyPgColumn };

/** Shared mapping for every table. Drizzle types are widened here and validated by Zod on read. */
export abstract class PostgresRepository<Entity extends { id: string }> {
  constructor(
    protected readonly db: Database,
    protected readonly table: Table,
    protected readonly entity: string,
    protected readonly schema: z.ZodType<Entity>,
  ) {}

  protected toEntity(row: Record<string, unknown>): Entity {
    return this.schema.parse(row);
  }

  protected async insert(fields: object, stamp = true): Promise<Entity> {
    const now = new Date();
    const values = { id: randomUUID(), ...fields, createdAt: now, ...(stamp ? { updatedAt: now } : {}) };
    const rows = await guardUnique(this.entity, () =>
      this.db.insert(this.table).values(values as never).returning(),
    );
    return this.toEntity(rows[0] as Record<string, unknown>);
  }

  async findById(id: string): Promise<Entity | null> {
    if (!idSchema.safeParse(id).success) return null;
    return this.findOne(eq(this.table.id, id));
  }

  protected async findOne(where: SQL | undefined): Promise<Entity | null> {
    const [row] = await this.db.select().from(this.table).where(where).limit(1);
    return row ? this.toEntity(row as Record<string, unknown>) : null;
  }

  protected async applyUpdate(id: string, fields: object, stamp = true): Promise<Entity> {
    if (!idSchema.safeParse(id).success) throw new NotFoundError(this.entity, id);
    const values = stamp ? { ...fields, updatedAt: new Date() } : fields;
    const rows = await guardUnique(this.entity, () =>
      this.db.update(this.table).set(values as never).where(eq(this.table.id, id)).returning(),
    );
    if (rows.length === 0) throw new NotFoundError(this.entity, id);
    return this.toEntity(rows[0] as Record<string, unknown>);
  }

  async delete(id: string): Promise<boolean> {
    if (!idSchema.safeParse(id).success) return false;
    const rows = await this.db.delete(this.table).where(eq(this.table.id, id)).returning({ id: this.table.id });
    return rows.length === 1;
  }

  protected async paginate(where: SQL | undefined, orderBy: SQL[], query?: PageQuery): Promise<Paginated<Entity>> {
    const { page, perPage, skip } = normalizePage(query);
    const [rows, total] = await Promise.all([
      // `id` keeps pages stable when many rows share a timestamp.
      this.db.select().from(this.table).where(where).orderBy(...orderBy, this.table.id).limit(perPage).offset(skip),
      this.db.$count(this.table, where),
    ]);
    return toPaginated(rows.map((row) => this.toEntity(row as Record<string, unknown>)), total, page, perPage);
  }
}

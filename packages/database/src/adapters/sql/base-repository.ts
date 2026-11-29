import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { ConflictError, NotFoundError } from "../../errors";
import type { Paginated } from "../../interfaces/repositories";
import { normalizePage, toPaginated } from "../../repositories/pagination";
import { idSchema, type PageQuery } from "../../schemas";
import type { SqlDriver, SqlExecutor, SqlRow, SqlValue } from "./driver";
import type { Table } from "./tables";

export interface Condition {
  text: string;
  params: SqlValue[];
}

export type Order = [field: string, direction: "asc" | "desc"];

export const and = (...conditions: (Condition | undefined)[]): Condition | undefined => {
  const present = conditions.filter((condition) => condition !== undefined);
  if (present.length === 0) return undefined;
  return { text: present.map((condition) => `(${condition.text})`).join(" AND "), params: present.flatMap((condition) => condition.params) };
};

const or = (conditions: Condition[]): Condition => ({ text: conditions.map((condition) => `(${condition.text})`).join(" OR "), params: conditions.flatMap((condition) => condition.params) });

/** `!` is the escape character in LIKE here, because a backslash means different things per engine. */
const escapeLike = (value: string) => value.replace(/[!%_]/g, "!$&");

/** Reads and writes one table's rows, converting each column to and from its stored form. */
export class TableColumns {
  constructor(
    readonly table: Table,
    private readonly driver: SqlDriver,
  ) {}

  private column(field: string) {
    const column = this.table.columns[field];
    if (!column) throw new Error(`${this.table.name} has no field ${field}`);
    return column;
  }

  quoted(field: string): string {
    return this.driver.dialect.quote(this.column(field).name);
  }

  get name(): string {
    return this.driver.dialect.quote(this.table.name);
  }

  encode(field: string, value: unknown): SqlValue {
    const { type } = this.column(field);
    if (value === null || value === undefined) return type === "json" ? JSON.stringify(null) : null;
    if (type === "date") return this.driver.dialect.encodeDate(value as Date);
    if (type === "boolean") return value ? 1 : 0;
    if (type === "json" || type === "list") return JSON.stringify(value);
    return value as SqlValue;
  }

  decode(row: SqlRow): Record<string, unknown> {
    const decoded: Record<string, unknown> = {};
    for (const [field, column] of Object.entries(this.table.columns)) {
      const value = row[column.name];
      if (column.type === "json" || column.type === "list") decoded[field] = JSON.parse(value as string);
      else if (value === null || value === undefined) decoded[field] = null;
      else if (column.type === "date") decoded[field] = this.driver.dialect.decodeDate(value);
      else if (column.type === "boolean") decoded[field] = Number(value) === 1;
      else if (column.type === "integer") decoded[field] = Number(value);
      else decoded[field] = value;
    }
    return decoded;
  }

  private compare(field: string, operator: string, value: unknown): Condition {
    return { text: `${this.quoted(field)} ${operator} ?`, params: [this.encode(field, value)] };
  }

  eq = (field: string, value: unknown) => this.compare(field, "=", value);
  ne = (field: string, value: unknown) => this.compare(field, "<>", value);
  lt = (field: string, value: unknown) => this.compare(field, "<", value);
  lte = (field: string, value: unknown) => this.compare(field, "<=", value);
  gte = (field: string, value: unknown) => this.compare(field, ">=", value);

  in(field: string, values: unknown[]): Condition {
    return { text: `${this.quoted(field)} IN (${values.map(() => "?").join(", ")})`, params: values.map((value) => this.encode(field, value)) };
  }

  /** Stored lists are JSON, so an item's quotes mark exactly where it starts and ends. */
  contains(field: string, item: string): Condition {
    return { text: `INSTR(${this.quoted(field)}, ?) > 0`, params: [JSON.stringify(item)] };
  }

  /** Plain text, in any case. Engines disagree on LIKE's case rules, so both sides are lowered. */
  search(fields: string[], text: string): Condition {
    const pattern = `%${escapeLike(text)}%`;
    return or(fields.map((field) => ({ text: `LOWER(${this.quoted(field)}) LIKE LOWER(?) ESCAPE '!'`, params: [pattern] })));
  }

  where(condition: Condition | undefined): { text: string; params: SqlValue[] } {
    return condition ? { text: ` WHERE ${condition.text}`, params: condition.params } : { text: "", params: [] };
  }
}

/** Shared mapping for every table. Rows are validated by Zod on the way out, as on other engines. */
export abstract class SqlRepository<Entity extends { id: string }> {
  protected readonly columns: TableColumns;

  constructor(
    protected readonly driver: SqlDriver,
    protected readonly table: Table,
    protected readonly entity: string,
    protected readonly schema: z.ZodType<Entity>,
  ) {
    this.columns = new TableColumns(table, driver);
  }

  protected toEntity(row: SqlRow): Entity {
    return this.schema.parse(this.columns.decode(row));
  }

  protected async guardUnique<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      // The driver's message quotes the clashing value, so it never travels further than this.
      if (this.driver.isUniqueViolation(error)) throw new ConflictError(this.entity, []);
      throw error;
    }
  }

  protected insertStatement(fields: Record<string, unknown>, prefix = "INSERT INTO"): { statement: string; params: SqlValue[] } {
    const names = Object.keys(fields).filter((field) => fields[field] !== undefined);
    const statement = `${prefix} ${this.columns.name} (${names.map((field) => this.columns.quoted(field)).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`;
    return { statement, params: names.map((field) => this.columns.encode(field, fields[field])) };
  }

  protected async insert(fields: object, stamp = true, executor: SqlExecutor = this.driver): Promise<Entity> {
    const now = new Date();
    const id = randomUUID();
    const values = { id, ...fields, createdAt: now, ...(stamp ? { updatedAt: now } : {}) };
    const { statement, params } = this.insertStatement(values);
    await this.guardUnique(() => executor.run(statement, params));
    return (await this.findWhere(this.columns.eq("id", id), executor))!;
  }

  async findById(id: string): Promise<Entity | null> {
    if (!idSchema.safeParse(id).success) return null;
    return this.findWhere(this.columns.eq("id", id));
  }

  protected async findWhere(condition: Condition | undefined, executor: SqlExecutor = this.driver): Promise<Entity | null> {
    const where = this.columns.where(condition);
    const [row] = await executor.all(`SELECT * FROM ${this.columns.name}${where.text} LIMIT 1`, where.params);
    return row ? this.toEntity(row) : null;
  }

  protected async selectWhere(condition: Condition | undefined): Promise<Entity[]> {
    const where = this.columns.where(condition);
    const rows = await this.driver.all(`SELECT * FROM ${this.columns.name}${where.text}`, where.params);
    return rows.map((row) => this.toEntity(row));
  }

  protected async applyUpdate(id: string, fields: object, stamp = true): Promise<Entity> {
    if (!idSchema.safeParse(id).success) throw new NotFoundError(this.entity, id);
    const values: Record<string, unknown> = stamp ? { ...fields, updatedAt: new Date() } : { ...fields };
    const names = Object.keys(values).filter((field) => values[field] !== undefined);
    const assignments = names.map((field) => `${this.columns.quoted(field)} = ?`).join(", ");
    const params = [...names.map((field) => this.columns.encode(field, values[field])), id];
    await this.guardUnique(() => this.driver.run(`UPDATE ${this.columns.name} SET ${assignments} WHERE ${this.columns.quoted("id")} = ?`, params));
    const updated = await this.findById(id);
    if (!updated) throw new NotFoundError(this.entity, id);
    return updated;
  }

  async delete(id: string): Promise<boolean> {
    if (!idSchema.safeParse(id).success) return false;
    return (await this.deleteWhere(this.columns.eq("id", id))) === 1;
  }

  protected async deleteWhere(condition: Condition | undefined): Promise<number> {
    const where = this.columns.where(condition);
    return this.driver.run(`DELETE FROM ${this.columns.name}${where.text}`, where.params);
  }

  protected async countWhere(condition?: Condition): Promise<number> {
    const where = this.columns.where(condition);
    const [row] = await this.driver.all(`SELECT COUNT(*) AS total FROM ${this.columns.name}${where.text}`, where.params);
    return Number(row?.total ?? 0);
  }

  protected orderBy(order: Order[]): string {
    return order.map(([field, direction]) => `${this.columns.quoted(field)} ${direction === "desc" ? "DESC" : "ASC"}`).join(", ");
  }

  protected async paginate(condition: Condition | undefined, order: Order[], query?: PageQuery): Promise<Paginated<Entity>> {
    const { page, perPage, skip } = normalizePage(query);
    const where = this.columns.where(condition);
    // `id` keeps pages stable when many rows share a timestamp.
    const sort = this.orderBy([...order, ["id", "asc"]]);
    // Whole numbers checked above, written in place because MySQL refuses them as prepared parameters.
    const statement = `SELECT * FROM ${this.columns.name}${where.text} ORDER BY ${sort} LIMIT ${perPage} OFFSET ${skip}`;
    const [rows, total] = await Promise.all([this.driver.all(statement, where.params), this.countWhere(condition)]);
    return toPaginated(rows.map((row) => this.toEntity(row)), total, page, perPage);
  }
}

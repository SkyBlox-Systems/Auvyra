import { randomUUID } from "node:crypto";
import { MongoServerError, type Collection, type Document, type Filter, type Sort } from "mongodb";
import type { z } from "zod";
import { ConflictError, NotFoundError } from "../../errors";
import type { Paginated } from "../../interfaces/repositories";
import { normalizePage, toPaginated } from "../../repositories/pagination";
import { idSchema, type PageQuery } from "../../schemas";

export type StoredDocument = Document & { _id: string };

const DUPLICATE_KEY = 11000;

/** Rewrites E11000 into a `ConflictError`, keeping only the field names. */
export async function guardUnique<T>(entity: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof MongoServerError && error.code === DUPLICATE_KEY) {
      throw new ConflictError(entity, Object.keys(error.keyPattern ?? {}));
    }
    throw error;
  }
}

/** Shared document mapping for every collection. IDs are application UUIDs in `_id`. */
export abstract class MongoRepository<Entity extends { id: string }> {
  constructor(
    protected readonly collection: Collection<StoredDocument>,
    protected readonly entity: string,
    protected readonly schema: z.ZodType<Entity>,
  ) {}

  protected toEntity(document: StoredDocument): Entity {
    const { _id, ...fields } = document;
    return this.schema.parse({ id: _id, ...fields });
  }

  protected async insert(fields: Omit<Entity, "id" | "createdAt" | "updatedAt">, stamp = true): Promise<Entity> {
    const now = new Date();
    const document: StoredDocument = {
      _id: randomUUID(),
      ...fields,
      createdAt: now,
      ...(stamp ? { updatedAt: now } : {}),
    };
    await guardUnique(this.entity, () => this.collection.insertOne(document));
    return this.toEntity(document);
  }

  async findById(id: string): Promise<Entity | null> {
    if (!idSchema.safeParse(id).success) return null;
    const document = await this.collection.findOne({ _id: id });
    return document ? this.toEntity(document) : null;
  }

  protected async findOne(filter: Filter<StoredDocument>): Promise<Entity | null> {
    const document = await this.collection.findOne(filter);
    return document ? this.toEntity(document) : null;
  }

  protected async applyUpdate(id: string, update: Document, stamp = true): Promise<Entity> {
    if (!idSchema.safeParse(id).success) throw new NotFoundError(this.entity, id);
    const merged = stamp ? { ...update, $set: { ...update.$set, updatedAt: new Date() } } : update;
    const document = await guardUnique(this.entity, () =>
      this.collection.findOneAndUpdate({ _id: id }, merged, { returnDocument: "after" }),
    );
    if (!document) throw new NotFoundError(this.entity, id);
    return this.toEntity(document);
  }

  async delete(id: string): Promise<boolean> {
    if (!idSchema.safeParse(id).success) return false;
    const result = await this.collection.deleteOne({ _id: id });
    return result.deletedCount === 1;
  }

  protected async paginate(
    filter: Filter<StoredDocument>,
    sort: Sort,
    query?: PageQuery,
  ): Promise<Paginated<Entity>> {
    const { page, perPage, skip } = normalizePage(query);
    const [documents, total] = await Promise.all([
      // `_id` keeps pages stable when many records share a timestamp.
      this.collection.find(filter).sort(withTieBreak(sort)).skip(skip).limit(perPage).toArray(),
      this.collection.countDocuments(filter),
    ]);
    return toPaginated(documents.map((document) => this.toEntity(document)), total, page, perPage);
  }
}

function withTieBreak(sort: Sort): Sort {
  return { ...(sort as Record<string, 1 | -1>), _id: 1 };
}

/** Drops undefined keys from a filter object built from optional, validated fields. */
export function definedFields(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

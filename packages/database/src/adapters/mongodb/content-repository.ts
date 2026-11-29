import type { Collection } from "mongodb";
import type { z } from "zod";
import { NotFoundError } from "../../errors";
import type { ContentRepository, Paginated } from "../../interfaces/repositories";
import { contentFilterSchema, idSchema, slugSchema, type ContentFilter, type PageQuery, type PublishStatus } from "../../schemas";
import { definedFields, MongoRepository, type StoredDocument } from "./base-repository";

interface ContentEntity {
  id: string;
  status: PublishStatus;
  publishedAt: Date | null;
}

export class MongoContentRepository<Entity extends ContentEntity, Create, Update extends object>
  extends MongoRepository<Entity>
  implements ContentRepository<Entity, Create, Update>
{
  constructor(
    collection: Collection<StoredDocument>,
    entity: string,
    schema: z.ZodType<Entity>,
    private readonly createSchema: z.ZodType<Omit<Entity, "id" | "createdAt" | "updatedAt">, Create>,
    private readonly updateSchema: z.ZodType<Partial<Entity>, Update>,
  ) {
    super(collection, entity, schema);
  }

  async create(input: Create): Promise<Entity> {
    return this.insert(stampPublication(this.createSchema.parse(input)));
  }

  async update(id: string, patch: Update): Promise<Entity> {
    if (!idSchema.safeParse(id).success) throw new NotFoundError(this.entity, id);
    const fields = this.updateSchema.parse(patch);
    if (fields.status === "published" && fields.publishedAt === undefined) {
      const current = await this.findById(id);
      if (current && !current.publishedAt) return this.applyUpdate(id, { $set: { ...fields, publishedAt: new Date() } });
    }
    return this.applyUpdate(id, { $set: fields });
  }

  async findBySlug(stationId: string, slug: string): Promise<Entity | null> {
    return this.findOne({ stationId: idSchema.parse(stationId), slug: slugSchema.parse(slug) });
  }

  async list(filter: ContentFilter, query?: PageQuery): Promise<Paginated<Entity>> {
    return this.paginate(toQuery(filter), { publishedAt: -1, createdAt: -1 }, query);
  }

  async count(filter: ContentFilter): Promise<number> {
    return this.collection.countDocuments(toQuery(filter));
  }

  async listPublished(stationId: string, query?: PageQuery, now = new Date()): Promise<Paginated<Entity>> {
    return this.paginate(
      { stationId: idSchema.parse(stationId), status: "published", publishedAt: { $lte: now } },
      { publishedAt: -1 },
      query,
    );
  }
}

function toQuery(filter: ContentFilter) {
  const { stationId, status, category, tag, search, publishedBefore, authorId } = contentFilterSchema.parse(filter);
  return definedFields({
    stationId,
    status,
    authorId,
    category,
    tags: tag,
    title: search ? { $regex: search.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&"), $options: "i" } : undefined,
    publishedAt: publishedBefore ? { $lte: publishedBefore } : undefined,
  });
}

function stampPublication<Fields extends { status: PublishStatus; publishedAt: Date | null }>(fields: Fields): Fields {
  return fields.status === "published" && !fields.publishedAt ? { ...fields, publishedAt: new Date() } : fields;
}

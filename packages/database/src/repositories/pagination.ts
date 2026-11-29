import type { Paginated } from "../interfaces/repositories";
import { pageQuerySchema, type PageQuery } from "../schemas";

export function normalizePage(query: PageQuery = {}) {
  const { page, perPage } = pageQuerySchema.parse(query);
  return { page, perPage, skip: (page - 1) * perPage };
}

export function toPaginated<T>(items: T[], total: number, page: number, perPage: number): Paginated<T> {
  return { items, total, page, perPage, totalPages: Math.ceil(total / perPage) };
}

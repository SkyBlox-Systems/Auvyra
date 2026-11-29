/** Split from the content service so client components can import it without server code. */
export type ContentKind = "news" | "articles" | "pages";

export const contentLabels: Record<ContentKind, { singular: string; plural: string }> = {
  news: { singular: "news post", plural: "News" },
  articles: { singular: "article", plural: "Articles" },
  pages: { singular: "page", plural: "Pages" },
};

/** Where an item appears on the public website. */
export function publicPath(kind: ContentKind, slug: string): string {
  return kind === "pages" ? `/${slug}` : `/${kind}/${slug}`;
}

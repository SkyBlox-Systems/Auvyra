import type { Article, News } from "@auvyra/database";
import { MessagesSquare } from "lucide-react";
import { getEnv } from "@/lib/env";
import { formatDate, formatRelative } from "@/lib/format";
import { getPublicSite, toPost } from "@/lib/public-site";
import { commentData } from "@/lib/services/community";
import { CommentForm } from "./community";
import { ContentArticle } from "./content-article";
import { JsonLd } from "./json-ld";
import { EmptyNote, RailSection } from "./sections";
import { ViewBeacon } from "./view-beacon";
import { getI18n } from "@/lib/i18n/server";

/** One news story or article, with everything around it that the words alone do not need. */
export async function PostPage({ item, kind }: { item: News | Article; kind: "news" | "articles" }) {
  const { t, language } = await getI18n();
  const { db, station, config, preview } = await getPublicSite();
  const path = `/${kind}` as const;
  const [author, recent, comments] = await Promise.all([
    item.authorId ? db.users.findById(item.authorId) : null,
    db[kind].listPublished(station.id, { perPage: 100 }),
    config.features.comments ? db.records.list({ stationId: station.id, kind: "comment", parentId: item.id, status: "approved" }, { perPage: 100 }) : null,
  ]);

  const index = recent.items.findIndex((other) => other.id === item.id);
  const newer = index > 0 ? recent.items[index - 1] : undefined;
  const older = index >= 0 ? recent.items[index + 1] : undefined;
  // Anything on the same topic first. A sort keeps the rest newest first.
  const related = recent.items
    .filter((other) => other.id !== item.id)
    .toSorted((a, b) => Number(b.category === item.category) - Number(a.category === item.category))
    .slice(0, 3);
  const url = `${getEnv().APP_URL.replace(/\/$/, "")}${path}/${item.slug}`;
  const shown = (comments?.items ?? []).flatMap((record) => {
    const comment = commentData(record);
    return comment ? [{ id: record.id, createdAt: record.createdAt, ...comment }] : [];
  });

  return (
    <>
      {!preview && <ViewBeacon kind={kind} id={item.id} />}
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": kind === "news" ? "NewsArticle" : "Article",
          headline: item.title,
          url,
          image: item.featuredImageUrl ?? undefined,
          datePublished: item.publishedAt?.toISOString(),
          dateModified: item.updatedAt.toISOString(),
          author: author ? { "@type": "Person", name: author.name } : undefined,
          publisher: { "@type": "Organization", name: station.name },
        }}
      />
      <ContentArticle
        item={item}
        timezone={station.timezone}
        author={author?.name}
        back={{ href: path, label: kind === "news" ? "All news" : "All articles" }}
        related={related.map((other) => toPost(path, other))}
        shareUrl={url}
        newer={newer && { href: `${path}/${newer.slug}`, title: newer.title }}
        older={older && { href: `${path}/${older.slug}`, title: older.title }}
      >
        {config.features.comments && (
          <RailSection title={shown.length > 0 ? t("Comments ({count})", { count: shown.length }) : t("Comments")} icon={MessagesSquare}>
            {shown.length === 0 ? (
              <EmptyNote>{t("Be the first to comment.")}</EmptyNote>
            ) : (
              <ul className="grid gap-2">
                {shown.map((comment) => (
                  <li key={comment.id} className="site-card rounded-lg border border-border bg-surface p-3">
                    <p className="text-sm wrap-anywhere whitespace-pre-line">{comment.body}</p>
                    <p className="mt-1 text-xs text-muted">
                      {comment.name} · <time dateTime={comment.createdAt.toISOString()} title={formatDate(comment.createdAt, station.timezone, language)}>{formatRelative(comment.createdAt, undefined, language)}</time>
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-5">
              <CommentForm kind={kind} id={item.id} />
            </div>
          </RailSection>
        )}
      </ContentArticle>
    </>
  );
}

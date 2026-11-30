import type { Article, News } from "@auvyra/database";
import { Button, cn, Input } from "@auvyra/ui";
import { Search } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Pager } from "@/components/dashboard/ui";
import { getPublicSite, queryText, sitePage, toPost, type SearchParams } from "@/lib/public-site";
import { PageBlocks } from "./blocks";
import { EmptyNote, LeadStory, PageBody, PageHero, PostCards } from "./sections";
import { getT } from "@/lib/i18n/server";

const PER_PAGE = 12;
const MOST_TAGS = 12;

const COPY = {
  news: { title: "News", description: "The latest from the station." },
  articles: { title: "Articles", description: "Features, interviews and longer reads." },
};

function Chip({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={cn("rounded-full border px-3 py-1 text-sm transition-colors", active ? "border-primary bg-primary/15 text-foreground" : "border-border text-muted hover:text-foreground")}
    >
      {children}
    </Link>
  );
}

/** The News and Articles pages, which differ only in their wording. */
export async function PostIndex({ kind, params }: { kind: "news" | "articles"; params: SearchParams }) {
  const t = await getT();
  const { db, station, config } = await getPublicSite();
  const settings = sitePage(config, kind);
  const path = `/${kind}` as const;
  const page = Math.max(1, Number.parseInt(queryText(params.page, 6), 10) || 1);
  const query = queryText(params.q, 120);
  const category = queryText(params.category, 80);
  const tag = queryText(params.tag, 40);

  const [result, recent] = await Promise.all([
    db[kind].list(
      { stationId: station.id, status: "published", publishedBefore: new Date(), search: query || undefined, category: category || undefined, tag: tag || undefined },
      { page, perPage: PER_PAGE },
    ),
    db[kind].listPublished(station.id, { perPage: 100 }),
  ]);

  const posts = result.items.map((item) => toPost(path, item));
  const filtering = Boolean(query || category || tag);
  const lead = page === 1 && !filtering ? posts[0] : undefined;
  const rest = lead ? posts.slice(1) : posts;
  const listed: (News | Article)[] = recent.items;
  const categories = [...new Set(listed.flatMap((item) => item.category ?? []))].toSorted();
  const tags = [...new Set(listed.flatMap((item) => ("tags" in item ? item.tags : [])))].toSorted().slice(0, MOST_TAGS);

  const link = (change: Record<string, string>) => {
    const next = new URLSearchParams(Object.entries({ q: query, category, tag, ...change }).filter(([, value]) => value)).toString();
    return next ? `${path}?${next}` : path;
  };

  return (
    <>
      <PageHero eyebrow={station.name} title={settings.title || t(COPY[kind].title)} description={settings.description || t(COPY[kind].description)}>
        {config.features.search && (
          <form action={path} className="mt-5 flex max-w-xl gap-2">
            {category && <input type="hidden" name="category" value={category} />}
            {tag && <input type="hidden" name="tag" value={tag} />}
            <Input name="q" type="search" defaultValue={query} placeholder={t("Search by headline")} aria-label={t(kind === "news" ? "Search news" : "Search articles")} className="bg-surface/80" />
            <Button type="submit">
              <Search aria-hidden="true" /> {t("Search")}
            </Button>
          </form>
        )}
      </PageHero>
      <PageBlocks blocks={settings.blocks} place="above" />
      <PageBody>
        {(categories.length > 0 || tags.length > 0) && (
          <nav aria-label={t("Filter by topic")} className="mb-5 flex flex-wrap gap-2">
            <Chip href={link({ category: "", tag: "" })} active={!category && !tag}>
              {t("All")}
            </Chip>
            {categories.map((value) => (
              <Chip key={value} href={link({ category: value, tag: "" })} active={value === category}>
                {value}
              </Chip>
            ))}
            {tags.map((value) => (
              <Chip key={value} href={link({ tag: value, category: "" })} active={value === tag}>
                #{value}
              </Chip>
            ))}
          </nav>
        )}
        {posts.length === 0 ? (
          <EmptyNote>{filtering ? t("Nothing matched that search.") : t("Nothing has been published yet.")}</EmptyNote>
        ) : (
          <>
            {lead && <LeadStory post={lead} timezone={station.timezone} />}
            <PostCards posts={rest} timezone={station.timezone} />
          </>
        )}
        <Pager page={result.page} totalPages={result.totalPages} href={(next) => link({ page: String(next) })} />
      </PageBody>
      <PageBlocks blocks={settings.blocks} />
    </>
  );
}

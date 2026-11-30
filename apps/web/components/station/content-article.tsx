import { Badge } from "@auvyra/ui";
import { ArrowLeft, ArrowRight, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { formatDate, readingMinutes } from "@/lib/format";
import type { PostSummary } from "@/lib/public-site";
import { sanitizeRichText } from "@/lib/sanitize";
import { BrandIcon } from "./brand-icon";
import { PostCards, RailSection } from "./sections";
import { ShareButton } from "./share-button";
import { getI18n, getT } from "@/lib/i18n/server";

interface Readable {
  title: string;
  body: string;
  publishedAt: Date | null;
  excerpt?: string | null;
  category?: string | null;
  tags?: string[];
  featuredImageUrl?: string | null;
  seo: { title: string | null; description: string | null };
}

export function contentMetadata(item: Readable): Metadata {
  const description = item.seo.description ?? item.excerpt ?? undefined;
  return {
    title: item.seo.title ?? item.title,
    description,
    openGraph: {
      title: item.seo.title ?? item.title,
      description,
      type: "article",
      images: item.featuredImageUrl ? [item.featuredImageUrl] : undefined,
    },
  };
}

interface ArticleProps {
  item: Readable;
  timezone: string;
  author?: string | null;
  /** Dated posts have a list to return to and neighbours to suggest. Custom pages have neither. */
  back?: { href: string; label: string };
  related?: PostSummary[];
  /** The address to share. Social networks need it in full. */
  shareUrl?: string;
  newer?: Neighbour;
  older?: Neighbour;
  /** Sits between the post and the suggestions, for comments. */
  children?: ReactNode;
}

interface Neighbour {
  href: string;
  title: string;
}

async function ShareLinks({ title, url }: { title: string; url: string }) {
  const t = await getT();
  const text = encodeURIComponent(title);
  const link = encodeURIComponent(url);
  const networks = [
    { platform: "x", label: "X", href: `https://x.com/intent/post?text=${text}&url=${link}` },
    { platform: "facebook", label: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${link}` },
    { platform: "whatsapp", label: "WhatsApp", href: `https://wa.me/?text=${text}%20${link}` },
  ];
  return networks.map((network) => (
    <a key={network.platform} href={network.href} target="_blank" rel="noopener noreferrer" aria-label={t("Share on {network}", { network: network.label })} className="grid size-8 place-items-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-foreground">
      <BrandIcon platform={network.platform} className="size-4" />
    </a>
  ));
}

export async function ContentArticle({ item, timezone, author, back, related = [], shareUrl, newer, older, children }: ArticleProps) {
  const { t, language } = await getI18n();
  return (
    <>
      <article className="animate-rise-in mx-auto max-w-3xl px-4 py-8 sm:px-8 sm:py-12">
        {back && (
          <Link href={back.href} className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-foreground">
            <ArrowLeft className="size-4" aria-hidden="true" /> {t(back.label)}
          </Link>
        )}
        {item.category && (
          <p className="mb-3">
            <Badge>{item.category}</Badge>
          </p>
        )}
        <h1 className="font-display text-4xl font-semibold tracking-tight wrap-anywhere sm:text-5xl">{item.title}</h1>
        {item.excerpt && <p className="mt-3 text-lg text-muted">{item.excerpt}</p>}
        {item.publishedAt && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-y border-border py-2">
            <p className="text-sm text-muted">
              {author && `${author} · `}
              <time dateTime={item.publishedAt.toISOString()}>{formatDate(item.publishedAt, timezone, language)}</time>
              {` · ${t("{minutes} min read", { minutes: readingMinutes(item.body) })}`}
            </p>
            <div className="flex items-center gap-0.5">
              {shareUrl && <ShareLinks title={item.title} url={shareUrl} />}
              <ShareButton title={item.title} />
            </div>
          </div>
        )}
        {item.featuredImageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.featuredImageUrl} alt="" className="mt-6 max-h-[28rem] w-full rounded-xl object-cover" />
        )}
        <div className="prose-docs mt-6" dangerouslySetInnerHTML={{ __html: sanitizeRichText(item.body) }} />
        {(item.tags?.length ?? 0) > 0 && (
          <div className="mt-8 flex flex-wrap gap-2">
            {item.tags?.map((tag) => (
              <Badge key={tag}>{tag}</Badge>
            ))}
          </div>
        )}
        {(newer || older) && (
          <nav aria-label={t("More posts")} className="mt-8 grid gap-3 sm:grid-cols-2">
            {older && (
              <Link href={older.href} className="site-card group grid gap-0.5 rounded-lg border border-border bg-surface p-3 transition-colors hover:border-primary/60">
                <span className="flex items-center gap-1 text-xs text-muted">
                  <ArrowLeft className="size-3.5" aria-hidden="true" /> {t("Previous")}
                </span>
                <span className="truncate text-sm font-medium transition-colors group-hover:text-secondary">{older.title}</span>
              </Link>
            )}
            {newer && (
              <Link href={newer.href} className="site-card group grid gap-0.5 rounded-lg border border-border bg-surface p-3 text-right transition-colors hover:border-primary/60 sm:col-start-2">
                <span className="flex items-center justify-end gap-1 text-xs text-muted">
                  {t("Next")} <ArrowRight className="size-3.5" aria-hidden="true" />
                </span>
                <span className="truncate text-sm font-medium transition-colors group-hover:text-secondary">{newer.title}</span>
              </Link>
            )}
          </nav>
        )}
      </article>
      {children && <div className="mx-auto max-w-3xl px-4 pb-10 sm:px-8">{children}</div>}
      {related.length > 0 && (
        <div className="mx-auto site-width px-4 pb-10 sm:px-8">
          <RailSection title={t("Keep reading")} icon={Sparkles}>
            <PostCards posts={related} timezone={timezone} />
          </RailSection>
        </div>
      )}
    </>
  );
}

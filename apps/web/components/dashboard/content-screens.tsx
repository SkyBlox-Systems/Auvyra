import { Badge, Button, Card, cn, Input } from "@auvyra/ui";
import { ArrowLeft, FilePlus2, Pencil, Search } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { sanitizeRichText } from "@/lib/sanitize";
import { canEditContent, canManageKind, canReadContent, findStationContent, listStationContent } from "@/lib/services/content";
import { contentLabels, type ContentKind } from "@/lib/services/content-labels";
import { ContentFormLoader } from "./content-form-loader";
import { EmptyState, Forbidden } from "./states";
import { PageHeader, Pager } from "./ui";

export interface ContentSearchParams {
  status?: string;
  q?: string;
  page?: string;
}

function statusOf(item: { status: string; publishedAt: Date | null }) {
  if (item.status === "draft") return { label: "Draft", variant: "default" } as const;
  if (item.publishedAt && item.publishedAt > new Date()) return { label: "Scheduled", variant: "warning" } as const;
  return { label: "Published", variant: "success" } as const;
}

export async function ContentListScreen({ kind, searchParams }: { kind: ContentKind; searchParams: ContentSearchParams }) {
  const { user, station } = await getDashboardContext();
  if (kind === "pages" && !can(user.role, "station.view")) return <Forbidden />;
  const db = await getDb();
  const label = contentLabels[kind];
  const status = searchParams.status === "draft" || searchParams.status === "published" ? searchParams.status : undefined;
  const search = searchParams.q?.slice(0, 120) || undefined;
  const page = Math.max(1, Number.parseInt(searchParams.page ?? "1", 10) || 1);

  const seesEverything = can(user.role, "content.edit_any");
  const writes = canManageKind(user.role, kind);
  const filter: Parameters<typeof listStationContent>[3] = seesEverything
    ? { status, search }
    : status === "draft" && writes
      ? { status, search, authorId: user.id }
      : { status: "published" as const, search, publishedBefore: new Date() };
  const tabs = seesEverything
    ? [
        { label: "All", value: undefined },
        { label: "Drafts", value: "draft" },
        { label: "Published", value: "published" },
      ]
    : writes
      ? [
          { label: "Published", value: undefined },
          { label: "My drafts", value: "draft" },
        ]
      : [];
  const current = !seesEverything && status === "published" ? undefined : status;

  const result = await listStationContent(db, kind, station.id, filter, page);
  const authorIds = Array.from(new Set(result.items.flatMap((item) => (item.authorId ? [item.authorId] : []))));
  const authors = new Map((await Promise.all(authorIds.map((id) => db.users.findById(id)))).flatMap((author) => (author ? [[author.id, author.name]] : [])) as [string, string][]);

  const href = (next: { status?: string; page?: number }) => {
    const params = new URLSearchParams();
    if (next.status) params.set("status", next.status);
    if (search) params.set("q", search);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const query = params.toString();
    return `/dashboard/${kind}${query ? `?${query}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title={label.plural}
        action={
          canManageKind(user.role, kind) && (
            <Button asChild>
              <Link href={`/dashboard/${kind}/new`}>
                <FilePlus2 aria-hidden="true" /> New {label.singular}
              </Link>
            </Button>
          )
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filter by status" className="flex gap-1">
          {tabs.map((option) => (
            <Link
              key={option.label}
              href={href({ status: option.value })}
              aria-current={current === option.value ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm transition-colors",
                current === option.value ? "bg-primary/15 text-foreground" : "text-muted hover:text-foreground",
              )}
            >
              {option.label}
            </Link>
          ))}
        </nav>
        <form role="search" className="relative w-full sm:w-64">
          {status && <input type="hidden" name="status" value={status} />}
          <Search className="absolute top-3 left-3 size-4 text-muted" aria-hidden="true" />
          <Input name="q" type="search" aria-label={`Search ${label.plural.toLowerCase()}`} placeholder="Search titles" defaultValue={search} className="pl-9" />
        </form>
      </div>

      {result.items.length === 0 ? (
        <Card className="p-5">
          <EmptyState icon={Pencil} title={search || status ? "Nothing matches that" : `No ${label.plural.toLowerCase()} yet`}>
            {search || status ? "Try a different search or filter." : writes ? `Your first ${label.singular} starts as a private draft.` : "Published items appear here."}
          </EmptyState>
        </Card>
      ) : (
        <Card className="divide-y divide-border">
          {result.items.map((item) => {
            const badge = statusOf(item);
            return (
              <Link
                key={item.id}
                href={`/dashboard/${kind}/${item.id}${canEditContent(user, kind, item) ? "" : "/preview"}`}
                className="grid gap-x-4 gap-y-1 p-4 transition-colors first:rounded-t-lg last:rounded-b-lg hover:bg-elevated sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{item.title}</p>
                  <p className="truncate text-xs text-muted">
                    {[item.authorId ? authors.get(item.authorId) : null, item.category].filter(Boolean).join(" · ") || "No author"}
                  </p>
                </div>
                <span className="text-xs text-muted tabular-nums">{formatDate(item.publishedAt ?? item.updatedAt, station.timezone)}</span>
                <Badge variant={badge.variant}>{badge.label}</Badge>
              </Link>
            );
          })}
        </Card>
      )}
      <Pager page={result.page} totalPages={result.totalPages} href={(next) => href({ status, page: next })} />
    </>
  );
}

function BackLink({ kind }: { kind: ContentKind }) {
  return (
    <Link href={`/dashboard/${kind}`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
      <ArrowLeft className="size-3.5" aria-hidden="true" /> {contentLabels[kind].plural}
    </Link>
  );
}

const emptyValues = {
  id: null,
  title: "",
  slug: "",
  body: "",
  excerpt: "",
  category: "",
  tags: [],
  featuredImageUrl: "",
  seoTitle: "",
  seoDescription: "",
  status: "draft",
  publishedAt: null,
  showInNavigation: false,
} as const;

export async function NewContentScreen({ kind }: { kind: ContentKind }) {
  const { user } = await getDashboardContext();
  if (!canManageKind(user.role, kind)) return <Forbidden />;
  return (
    <>
      <BackLink kind={kind} />
      <PageHeader title={`New ${contentLabels[kind].singular}`} />
      <ContentFormLoader
        kind={kind}
        initial={{ ...emptyValues, tags: [] }}
        canPublish={can(user.role, "content.publish")}
        canDelete={false}
      />
    </>
  );
}

export async function EditContentScreen({ kind, id }: { kind: ContentKind; id: string }) {
  const { user, station } = await getDashboardContext();
  const db = await getDb();
  const item = await findStationContent(db, kind, id, station.id);
  if (!item) notFound();

  if (!canEditContent(user, kind, item)) {
    if (!canReadContent(user, kind, item)) notFound();
    redirect(`/dashboard/${kind}/${id}/preview`);
  }

  return (
    <>
      <BackLink kind={kind} />
      <PageHeader title={item.title} />
      <ContentFormLoader
        kind={kind}
        initial={{
          id: item.id,
          title: item.title,
          slug: item.slug,
          body: item.body,
          excerpt: item.excerpt ?? "",
          category: item.category ?? "",
          tags: item.tags ?? [],
          featuredImageUrl: item.featuredImageUrl ?? "",
          seoTitle: item.seo.title ?? "",
          seoDescription: item.seo.description ?? "",
          status: item.status,
          publishedAt: item.publishedAt?.toISOString() ?? null,
          showInNavigation: (item as { showInNavigation?: boolean }).showInNavigation ?? false,
        }}
        canPublish={can(user.role, "content.publish")}
        canDelete={can(user.role, "content.publish") || item.status === "draft"}
      />
    </>
  );
}

export async function PreviewContentScreen({ kind, id }: { kind: ContentKind; id: string }) {
  const { user, station } = await getDashboardContext();
  const db = await getDb();
  const item = await findStationContent(db, kind, id, station.id);
  // An unpublished item looks the same as one that does not exist.
  if (!item || !canReadContent(user, kind, item)) notFound();

  return (
    <article className="mx-auto max-w-2xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        {canEditContent(user, kind, item) ? (
          <Link href={`/dashboard/${kind}/${id}`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
            <ArrowLeft className="size-3.5" aria-hidden="true" /> Back to editor
          </Link>
        ) : (
          <BackLink kind={kind} />
        )}
        <Badge variant="warning">Preview</Badge>
      </div>
      {item.category && <p className="font-mono text-xs tracking-widest text-secondary uppercase">{item.category}</p>}
      <h1 className="mt-2 text-4xl font-semibold tracking-tight">{item.title}</h1>
      {item.excerpt && <p className="mt-3 text-lg text-muted">{item.excerpt}</p>}
      {item.featuredImageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.featuredImageUrl} alt="" className="mt-6 w-full rounded-lg object-cover" />
      )}
      <div className="prose-docs mt-6" dangerouslySetInnerHTML={{ __html: sanitizeRichText(item.body) }} />
      {(item.tags?.length ?? 0) > 0 && (
        <div className="mt-8 flex flex-wrap gap-2">
          {item.tags?.map((tag) => (
            <Badge key={tag}>{tag}</Badge>
          ))}
        </div>
      )}
    </article>
  );
}

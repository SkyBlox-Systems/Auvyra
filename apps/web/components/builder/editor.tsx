"use client";

import { Button, cn, Input, LogoMark, Select, Textarea } from "@auvyra/ui";
import { ArrowDown, ArrowLeft, ArrowUp, BookmarkPlus, Eye, ExternalLink, FileText, History, LayoutTemplate, Layers, Menu, Monitor, Paintbrush, PanelTop, Pencil, Plus, Redo2, Smartphone, SlidersHorizontal, Sparkles, SwatchBook, Tablet, Trash2, Undo2, Wand2, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { createSitePageAction, discardDraftAction, saveAppearanceAction, saveDraftAction, setSitePageLiveAction } from "@/app/dashboard/site-actions";
import { BlockFields, BlockStyleFields, VisibilityFields } from "@/components/dashboard/block-editor";
import { Field } from "@/components/dashboard/ui";
import { duplicateSection, insertSection, moveInList, moveSection, neighbourIndex, newSection, newSectionId, stepSection } from "@/lib/builder-ops";
import { PREVIEW_PREFIX } from "@/lib/preview";
import { findTemplate, SECTION_LIBRARY } from "@/lib/section-library";
import { blockName, HOMEPAGE_SECTIONS, pageSettings, SECTION_COLUMNS, sectionColumn, SITE_PAGES, type Block, type HomepageSection, type HomepageSectionId, type SectionColumn, type SitePageKey } from "@/lib/site-config";
import { AdvancedPanel, DesignPanel, ExtrasPanel, FeaturesPanel, Group, HeaderPanel, MenuPanel, ThemePanel, Toggle, TopBandPanel, type BuilderValues, type PanelProps } from "./panels";
import { AddSearch, HistoryPanel, TemplatesPanel } from "./site-panels";

const DEVICES = {
  desktop: { label: "Desktop", icon: Monitor, width: 1280 },
  tablet: { label: "Tablet", icon: Tablet, width: 768 },
  phone: { label: "Phone", icon: Smartphone, width: 390 },
};
type Device = keyof typeof DEVICES;

const PANELS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: "add", label: "Add", icon: Plus },
  { id: "layers", label: "Layers", icon: Layers },
  { id: "page", label: "Page", icon: FileText },
  { id: "menu", label: "Menu", icon: Menu },
  { id: "theme", label: "Theme", icon: Paintbrush },
  { id: "design", label: "Design", icon: SwatchBook },
  { id: "starter", label: "Starters", icon: LayoutTemplate },
  { id: "header", label: "Header", icon: PanelTop },
  { id: "extras", label: "Extras", icon: Wand2 },
  { id: "features", label: "Features", icon: Sparkles },
  { id: "history", label: "History", icon: History },
  { id: "advanced", label: "Advanced", icon: SlidersHorizontal },
];

const ZOOMS = { fit: "Fit", "1": "100%", "0.75": "75%", "0.5": "50%" };
type Zoom = keyof typeof ZOOMS;

const HISTORY_LIMIT = 60;
const SAVE_DELAY_MS = 500;

type Zone = SectionColumn | "page" | "page-above";

interface CustomPage {
  id: string;
  slug: string;
  title: string;
  live: boolean;
}

interface SitePage {
  key: string;
  label: string;
  path: string;
}

const sectionName = (section: HomepageSection) => (section.block ? blockName(section.block) : HOMEPAGE_SECTIONS[section.id as HomepageSectionId]);

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** A small sketch of a design, in the spirit of the page it will make. */
function TemplateSketch({ block }: { block: Block }) {
  const tone = block.style.background === "primary" ? "bg-primary/70" : block.style.background === "surface" ? "bg-elevated" : "bg-surface";
  const bar = "rounded-full bg-foreground/40";
  return (
    <span aria-hidden="true" className={cn("grid h-16 place-items-center overflow-hidden rounded-md border border-border p-2", tone)}>
      {block.type === "split" ? (
        <span className={cn("flex w-full items-center gap-2", block.flip && "flex-row-reverse")}>
          <span className="h-10 flex-1 rounded-sm bg-foreground/20" />
          <span className="grid flex-1 gap-1">
            <span className={cn("h-1.5 w-3/4", bar)} />
            <span className={cn("h-1 w-full", bar)} />
          </span>
        </span>
      ) : block.type === "cards" || block.type === "gallery" || block.type === "sponsors" || block.type === "stats" || block.type === "pricing" ? (
        <span className="flex w-full gap-1">
          {[0, 1, 2].map((item) => (
            <span key={item} className="h-10 flex-1 rounded-sm bg-foreground/20" />
          ))}
        </span>
      ) : block.type === "image" || block.type === "video" || block.type === "map" || block.type === "embed" ? (
        <span className="h-11 w-3/4 rounded-sm bg-foreground/20" />
      ) : block.type === "spacer" || block.type === "divider" ? (
        <span className="w-full border-y border-dashed border-border-strong py-2" />
      ) : (
        <span className="grid w-3/4 justify-items-center gap-1">
          <span className={cn("h-2 w-full", bar)} />
          <span className={cn("h-1 w-3/4", bar)} />
          {"label" in block && block.label && <span className="mt-0.5 h-2 w-8 rounded-sm bg-primary" />}
        </span>
      )}
    </span>
  );
}

function NewPageForm({ onCreated }: { onCreated: (page: CustomPage) => void }) {
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const result = await createSitePageAction(title);
          if (!result.ok) {
            setError(result.fields?.title ?? result.message ?? "That page could not be made.");
          } else if (result.id && result.slug) {
            onCreated({ id: result.id, slug: result.slug, title: title.trim(), live: false });
            setTitle("");
            setError(undefined);
          }
        });
      }}
    >
      <Field label="New page name" error={error}>
        <Input maxLength={200} placeholder="About us" value={title} onChange={(event) => setTitle(event.target.value)} />
      </Field>
      <Button type="submit" variant="secondary" size="sm" className="w-fit" disabled={pending || !title.trim()}>
        <Plus aria-hidden="true" /> {pending ? "Adding…" : "Add page"}
      </Button>
    </form>
  );
}

export function BuilderEditor({ initial, hasDraft, customPages, embedCode, startTool }: { initial: BuilderValues; hasDraft: boolean; customPages: CustomPage[]; embedCode: string; startTool?: string }) {
  const [values, setValues] = useState(initial);
  const [past, setPast] = useState<BuilderValues[]>([]);
  const [future, setFuture] = useState<BuilderValues[]>([]);
  const [panel, setPanel] = useState(PANELS.some((item) => item.id === startTool) ? startTool! : "add");
  const [selected, setSelected] = useState<string | null>(null);
  const [device, setDevice] = useState<Device>("desktop");
  const [zoom, setZoom] = useState<Zoom>("fit");
  const [viewing, setViewing] = useState(false);
  const [pageKey, setPageKey] = useState("home");
  const [ownPages, setOwnPages] = useState(customPages);
  const [status, setStatus] = useState(hasDraft ? "Unpublished changes" : "Up to date");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [publishing, startPublish] = useTransition();
  const [scale, setScale] = useState({ factor: 1, height: 800 });
  const [search, setSearch] = useState("");
  const [savingName, setSavingName] = useState<string | null>(null);
  const [copiedTo, setCopiedTo] = useState<{ id: string; label: string } | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const firstRun = useRef(true);
  const typing = useRef(false);
  // A key can arrive right behind the click that selected something, before React has rendered it.
  const selectedNow = useRef<string | null>(null);
  const pendingSave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const pages: SitePage[] = [
    { key: "home", label: "Homepage", path: "/" },
    ...(Object.keys(SITE_PAGES) as SitePageKey[]).map((key) => ({ key, label: SITE_PAGES[key], path: `/${key}` })),
    ...ownPages.map((page) => ({ key: page.slug, label: page.title, path: `/${page.slug}` })),
  ];
  const currentPage = pages.find((page) => page.key === pageKey) ?? pages[0]!;
  const isHome = pageKey === "home";
  const ownPage = ownPages.find((page) => page.slug === pageKey);

  const toCanvas = useCallback((message: Record<string, unknown>) => {
    frame.current?.contentWindow?.postMessage({ source: "auvyra-builder", ...message }, window.location.origin);
  }, []);

  /** Every design change goes through here, so undo covers all of them. */
  const commit = useCallback((update: (current: BuilderValues) => BuilderValues) => {
    // Typing on the page is one undo step, however many letters it takes.
    const continuing = typing.current;
    setValues((current) => {
      const next = update(current);
      if (next === current) return current;
      if (!continuing) {
        setPast((history) => [...history.slice(-HISTORY_LIMIT), current]);
        setFuture([]);
      }
      return next;
    });
  }, []);

  const set: PanelProps["set"] = useCallback((key, value) => commit((current) => ({ ...current, [key]: value })), [commit]);

  const undo = useCallback(() => {
    setPast((history) => {
      const previous = history.at(-1);
      if (!previous) return history;
      setValues((current) => {
        setFuture((later) => [current, ...later]);
        return previous;
      });
      return history.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setFuture((later) => {
      const next = later[0];
      if (!next) return later;
      setValues((current) => {
        setPast((history) => [...history, current]);
        return next;
      });
      return later.slice(1);
    });
  }, []);

  // Drafts save themselves, then the canvas refreshes in place without reloading.
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    setStatus("Saving…");
    pendingSave.current = setTimeout(async () => {
      const result = await saveDraftAction(values);
      if (result.ok) {
        setErrors({});
        setStatus("Draft saved");
        toCanvas({ type: "refresh" });
      } else {
        setErrors(result.fields ?? {});
        setStatus(Object.values(result.fields ?? {})[0] ?? result.message ?? "Could not save the draft");
      }
    }, SAVE_DELAY_MS);
    return () => clearTimeout(pendingSave.current);
  }, [values, toCanvas]);

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const measure = () => {
      const fit = Math.min(1, (element.clientWidth - 32) / DEVICES[device].width);
      const factor = zoom === "fit" ? fit : Number(zoom);
      setScale({ factor, height: (element.clientHeight - 32) / factor });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [device, zoom]);

  const patchPage = useCallback(
    (key: string, patch: Partial<ReturnType<typeof pageSettings>>) => commit((current) => ({ ...current, pages: { ...current.pages, [key]: { ...pageSettings(current, key), ...patch } } })),
    [commit],
  );

  const blockIndex = (id: string) => (id.startsWith("page:") ? Number(id.slice(5)) : -1);

  const updateBlock = useCallback(
    (id: string, update: (block: Block) => Block) => {
      const index = blockIndex(id);
      commit((current) => {
        if (index < 0) return { ...current, homepage: current.homepage.map((item) => (item.id === id && item.block ? { ...item, block: update(item.block) } : item)) };
        const settings = pageSettings(current, pageKey);
        return { ...current, pages: { ...current.pages, [pageKey]: { ...settings, blocks: settings.blocks.map((block, position) => (position === index ? update(block) : block)) } } };
      });
    },
    [commit, pageKey],
  );

  const updateSection = useCallback((id: string, patch: Partial<HomepageSection>) => commit((current) => ({ ...current, homepage: current.homepage.map((item) => (item.id === id ? { ...item, ...patch } : item)) })), [commit]);

  const addBlock = useCallback(
    (block: Block, zone: Zone, beforeId: string | null) => {
      if (zone === "page" || zone === "page-above" || !isHome) {
        const settings = pageSettings(values, pageKey);
        const at = beforeId ? blockIndex(beforeId) : settings.blocks.length;
        const blocks = [...settings.blocks];
        blocks.splice(at, 0, { ...block, style: { ...block.style, placement: zone === "page-above" ? "above" : "below" } } as Block);
        patchPage(pageKey, { blocks });
        setSelected(`page:${at}`);
        return;
      }
      const id = newSectionId();
      commit((current) => ({ ...current, homepage: insertSection(current.homepage, newSection(id, block), zone, beforeId) }));
      setSelected(id);
    },
    [commit, isHome, pageKey, patchPage, values],
  );

  const removeSection = useCallback(
    (id: string) => {
      const index = blockIndex(id);
      if (index >= 0) {
        patchPage(pageKey, { blocks: pageSettings(values, pageKey).blocks.filter((_, position) => position !== index) });
      } else {
        // A built-in section is only hidden, so it can always come back from the Add panel.
        commit((current) => ({
          ...current,
          homepage: current.homepage.flatMap((item) => (item.id !== id ? [item] : item.block ? [] : [{ ...item, enabled: false }])),
        }));
      }
      setSelected(null);
    },
    [commit, pageKey, patchPage, values],
  );

  const stepBlock = useCallback(
    (id: string, offset: -1 | 1) => {
      const index = blockIndex(id);
      if (index >= 0) {
        const { blocks } = pageSettings(values, pageKey);
        const target = neighbourIndex(blocks, index, offset);
        patchPage(pageKey, { blocks: moveInList(blocks, index, target) });
        setSelected(`page:${target}`);
      } else {
        commit((current) => ({ ...current, homepage: stepSection(current.homepage, id, offset) }));
      }
    },
    [commit, pageKey, patchPage, values],
  );

  const duplicate = useCallback(
    (id: string) => {
      const index = blockIndex(id);
      if (index >= 0) {
        const blocks = [...pageSettings(values, pageKey).blocks];
        blocks.splice(index + 1, 0, blocks[index]!);
        patchPage(pageKey, { blocks });
      } else {
        commit((current) => ({ ...current, homepage: duplicateSection(current.homepage, id, newSectionId()) }));
      }
    },
    [commit, pageKey, patchPage, values],
  );

  /** The same keys work wherever the focus is, including on the canvas, which forwards them here. */
  const pressKey = useCallback(
    (key: string, withControl: boolean, shift: boolean) => {
      const current = selectedNow.current;
      const fixed = !current || current === "header" || current === "footer" || current === "hero";
      if (withControl && key.toLowerCase() === "z") {
        if (shift) redo();
        else undo();
        return true;
      }
      if (withControl && key.toLowerCase() === "d" && !fixed) {
        duplicate(current);
        return true;
      }
      if ((key === "Delete" || key === "Backspace") && !fixed) {
        removeSection(current);
        return true;
      }
      if (key === "Escape" && current) {
        setSelected(null);
        return true;
      }
      return false;
    },
    [duplicate, redo, removeSection, undo],
  );

  useEffect(() => {
    selectedNow.current = selected;
  }, [selected]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const undoing = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z";
      if (!undoing && isTyping(event.target)) return;
      if (pressKey(event.key, event.ctrlKey || event.metaKey, event.shiftKey)) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pressKey]);

  useEffect(() => {
    const onMessage = (event: MessageEvent<Record<string, string | boolean | null | undefined>>) => {
      if (event.origin !== window.location.origin || event.data?.source !== "auvyra-canvas") return;
      const { type, id, field, value, action, payload, zone, beforeId, key, control, shift } = event.data as Record<string, string | null | undefined> & { control?: boolean; shift?: boolean };
      if (type === "select") {
        selectedNow.current = id ?? null;
        setSelected(id ?? null);
      } else if (type === "key" && key) {
        pressKey(key, control === true, shift === true);
      } else if (type === "edit" && id && field) {
        updateBlock(id, (block) => ({ ...block, [field]: value ?? "" }));
        typing.current = true;
      } else if (type === "edit-done") {
        typing.current = false;
      } else if (type === "action" && id) {
        if (action === "up") stepBlock(id, -1);
        if (action === "down") stepBlock(id, 1);
        if (action === "duplicate") duplicate(id);
        if (action === "remove") removeSection(id);
      } else if (type === "drop" && payload && zone) {
        const dropped = JSON.parse(payload) as { kind: string; id: string };
        if (dropped.kind === "new") {
          const template = findTemplate(dropped.id);
          if (template) addBlock(template.block, zone as Zone, beforeId ?? null);
        } else if (dropped.kind === "saved") {
          const saved = values.savedSections.find((item) => item.id === dropped.id);
          if (saved) addBlock(saved.block, zone as Zone, beforeId ?? null);
        } else if (dropped.kind === "built-in") {
          commit((current) => ({ ...current, homepage: moveSection(current.homepage.map((item) => (item.id === dropped.id ? { ...item, enabled: true } : item)), dropped.id, zone as SectionColumn, beforeId ?? null) }));
        } else if (dropped.kind === "move") {
          const from = blockIndex(dropped.id);
          if (from >= 0) {
            const blocks = pageSettings(values, pageKey).blocks.map((block, index) => (index === from ? ({ ...block, style: { ...block.style, placement: zone === "page-above" ? "above" : "below" } } as Block) : block));
            const to = beforeId ? blockIndex(beforeId) : blocks.length;
            patchPage(pageKey, { blocks: moveInList(blocks, from, to > from ? to - 1 : to) });
            setSelected(null);
          } else if (zone !== "page" && zone !== "page-above") {
            commit((current) => ({ ...current, homepage: moveSection(current.homepage, dropped.id, zone as SectionColumn, beforeId ?? null) }));
          }
        }
      } else if (type === "ready") {
        toCanvas({ type: "mode", mode: viewing ? "view" : "edit" });
        toCanvas({ type: "select", id: selected });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [addBlock, commit, duplicate, pageKey, patchPage, pressKey, removeSection, selected, stepBlock, toCanvas, updateBlock, values, viewing]);

  useEffect(() => toCanvas({ type: "mode", mode: viewing ? "view" : "edit" }), [viewing, toCanvas]);
  useEffect(() => toCanvas({ type: "select", id: selected }), [selected, toCanvas]);

  function changePage(key: string) {
    setPageKey(key);
    setSelected(null);
  }

  function publish() {
    // Publishing sends everything, and a late autosave would only recreate the draft.
    clearTimeout(pendingSave.current);
    startPublish(async () => {
      const result = await saveAppearanceAction(values);
      if (result.ok) {
        setErrors({});
        setStatus("Published");
      } else {
        setErrors(result.fields ?? {});
        setStatus(Object.values(result.fields ?? {})[0] ?? result.message ?? "Could not publish");
      }
    });
  }

  function discard() {
    if (!window.confirm("Throw away your unpublished changes?")) return;
    startPublish(async () => {
      await discardDraftAction();
      window.location.reload();
    });
  }

  function setPageLive(page: CustomPage, live: boolean) {
    const mark = (value: boolean) => setOwnPages((current) => current.map((item) => (item.id === page.id ? { ...item, live: value } : item)));
    mark(live);
    startPublish(async () => {
      const result = await setSitePageLiveAction(page.id, live);
      if (result.ok) return;
      mark(!live);
      setStatus(result.message ?? "Could not change that page");
    });
  }

  const panelProps: PanelProps = { values, set, errors };
  const section = values.homepage.find((item) => item.id === selected);
  const pageBlock = selected?.startsWith("page:") ? pageSettings(values, pageKey).blocks[blockIndex(selected)] : undefined;
  const selectedBlock = section?.block ?? pageBlock;
  const settings = pageSettings(values, pageKey);

  function saveSection(label: string) {
    if (!selectedBlock) return;
    set("savedSections", [...values.savedSections, { id: newSectionId(), label, block: selectedBlock }]);
    setSavingName(null);
  }

  function copyToPage(key: string) {
    if (!selectedBlock) return;
    if (key === "home") {
      commit((current) => ({ ...current, homepage: insertSection(current.homepage, newSection(newSectionId(), selectedBlock), "main", null) }));
    } else {
      patchPage(key, { blocks: [...pageSettings(values, key).blocks, selectedBlock] });
    }
    if (selected) setCopiedTo({ id: selected, label: pages.find((page) => page.key === key)?.label ?? "that page" });
  }

  const dragStart = (kind: string, id: string) => (event: React.DragEvent) => {
    event.dataTransfer.setData("text/plain", JSON.stringify({ kind, id }));
    event.dataTransfer.effectAllowed = "copyMove";
  };

  const defaultZone: Zone = isHome ? "main" : "page";
  const query = search.trim().toLowerCase();
  const library = SECTION_LIBRARY.map((group) => ({ ...group, templates: group.templates.filter((template) => !query || `${group.category} ${template.label}`.toLowerCase().includes(query)) })).filter((group) => group.templates.length > 0);
  const hiddenSections = values.homepage.filter((item) => !item.enabled && !item.block && item.id !== "hero");

  return (
    <>
    <div className="grid h-dvh place-items-center bg-background p-6 text-center text-foreground lg:hidden">
      <div>
        <p className="text-lg font-medium">The Site Builder needs a bigger screen.</p>
        <Link href="/dashboard" className="mt-2 inline-block text-secondary underline underline-offset-2">
          Back to the dashboard
        </Link>
      </div>
    </div>
    <div className="hidden h-dvh grid-rows-[3.5rem_minmax(0,1fr)] bg-background text-foreground lg:grid">
      <header className="flex items-center gap-2 border-b border-border bg-surface px-3">
        <Link href="/dashboard" aria-label="Back to the dashboard" className="flex items-center gap-1.5 text-sm text-muted hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" />
          <LogoMark className="size-6 text-foreground" />
        </Link>
        <Select aria-label="Page" className="ml-2 h-9 w-44" value={pageKey} onChange={(event) => changePage(event.target.value)}>
          {pages.map((page) => (
            <option key={page.key} value={page.key}>
              {page.label}
            </option>
          ))}
        </Select>
        <div className="flex gap-0.5">
          {(Object.keys(DEVICES) as Device[]).map((key) => {
            const { label, icon: Icon } = DEVICES[key];
            return (
              <Button key={key} type="button" variant={device === key ? "secondary" : "ghost"} size="icon" className="size-9" aria-label={`${label} view`} aria-pressed={device === key} onClick={() => setDevice(key)}>
                <Icon aria-hidden="true" />
              </Button>
            );
          })}
        </div>
        <Select aria-label="Zoom" className="h-9 w-20" value={zoom} onChange={(event) => setZoom(event.target.value as Zoom)}>
          {(Object.keys(ZOOMS) as Zoom[]).map((key) => (
            <option key={key} value={key}>
              {ZOOMS[key]}
            </option>
          ))}
        </Select>
        <div className="flex gap-0.5">
          <Button type="button" variant="ghost" size="icon" className="size-9" aria-label="Undo" disabled={past.length === 0} onClick={undo}>
            <Undo2 aria-hidden="true" />
          </Button>
          <Button type="button" variant="ghost" size="icon" className="size-9" aria-label="Redo" disabled={future.length === 0} onClick={redo}>
            <Redo2 aria-hidden="true" />
          </Button>
        </div>
        <p role="status" className="ml-2 min-w-0 flex-1 truncate text-xs text-muted">
          {status}
        </p>
        {status !== "Up to date" && status !== "Published" && (
          <Button type="button" variant="ghost" size="sm" disabled={publishing} onClick={discard}>
            Discard
          </Button>
        )}
        <Button type="button" variant={viewing ? "secondary" : "ghost"} size="sm" aria-pressed={viewing} onClick={() => setViewing(!viewing)}>
          {viewing ? <Pencil aria-hidden="true" /> : <Eye aria-hidden="true" />} {viewing ? "Back to editing" : "Preview"}
        </Button>
        <Button asChild variant="ghost" size="icon" className="size-9">
          <a href={`${PREVIEW_PREFIX}${currentPage.path}`} target="_blank" rel="noopener" aria-label="Open preview in a new tab">
            <ExternalLink aria-hidden="true" />
          </a>
        </Button>
        <Button type="button" size="sm" disabled={publishing} onClick={publish}>
          {publishing ? "Publishing…" : "Publish"}
        </Button>
      </header>

      <div className={cn("grid min-h-0", viewing ? "grid-cols-1" : "grid-cols-[4.5rem_19rem_minmax(0,1fr)_19rem]")}>
        {!viewing && (
          <nav aria-label="Builder tools" className="grid content-start gap-1 overflow-y-auto border-r border-border bg-surface p-1.5">
            {PANELS.map(({ id, label, icon: Icon }) => (
              <button key={id} type="button" aria-pressed={panel === id} onClick={() => setPanel(id)} className={cn("grid justify-items-center gap-1 rounded-md py-1.5 text-[11px]", panel === id ? "bg-primary/15 text-foreground" : "text-muted hover:text-foreground")}>
                <Icon className="size-5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </nav>
        )}

        {!viewing && (
          <aside aria-label={`${PANELS.find((item) => item.id === panel)?.label} panel`} className="grid content-start gap-4 overflow-y-auto border-r border-border bg-surface p-3">
            {panel === "add" && (
              <>
                <p className="text-xs text-muted">Drag a design onto the page, or click to add it.</p>
                <AddSearch value={search} onChange={setSearch} />
                {isHome && hiddenSections.length > 0 && !query && (
                  <Group title="Hidden sections">
                    {hiddenSections.map((item) => (
                      <button key={item.id} type="button" draggable onDragStart={dragStart("built-in", item.id)} onClick={() => updateSection(item.id, { enabled: true })} className="rounded-md border border-dashed border-border-strong p-2 text-left text-sm hover:border-primary">
                        {sectionName(item)}
                      </button>
                    ))}
                  </Group>
                )}
                {values.savedSections.length > 0 && !query && (
                  <Group title="Your saved sections">
                    <ul className="grid gap-1">
                      {values.savedSections.map((item) => (
                        <li key={item.id} className="flex items-center gap-1">
                          <button type="button" draggable onDragStart={dragStart("saved", item.id)} onClick={() => addBlock(item.block, defaultZone, null)} className="min-w-0 flex-1 truncate rounded-md border border-border p-2 text-left text-sm hover:border-primary">
                            {item.label}
                          </button>
                          <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Delete saved section ${item.label}`} onClick={() => set("savedSections", values.savedSections.filter((other) => other.id !== item.id))}>
                            <Trash2 aria-hidden="true" />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </Group>
                )}
                {library.map((group) => (
                  <Group key={group.category} title={group.category}>
                    <div className="grid grid-cols-2 gap-2">
                      {group.templates.map((template) => (
                        <button key={template.id} type="button" draggable aria-label={`Add ${template.label}`} data-template={template.id} onDragStart={dragStart("new", template.id)} onClick={() => addBlock(template.block, defaultZone, null)} className="grid cursor-grab gap-1 text-left text-xs text-muted hover:text-foreground">
                          <TemplateSketch block={template.block} />
                          {template.label}
                        </button>
                      ))}
                    </div>
                  </Group>
                ))}
                {library.length === 0 && <p className="text-sm text-muted">Nothing matched that.</p>}
              </>
            )}

            {panel === "layers" && (
              <Group title="On this page" hint="Click one to edit it.">
                <ul className="grid gap-1">
                  {isHome
                    ? values.homepage.map((item) => (
                        <li key={item.id} className="flex items-center gap-1">
                          <input type="checkbox" aria-label={`Show ${sectionName(item)}`} className="size-4 accent-primary" checked={item.enabled} onChange={(event) => updateSection(item.id, { enabled: event.target.checked })} />
                          <button type="button" className={cn("min-w-0 flex-1 truncate rounded px-1 py-1 text-left text-sm", selected === item.id && "bg-primary/15")} onClick={() => setSelected(item.id)}>
                            {sectionName(item)}
                          </button>
                          <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`Move ${sectionName(item)} up`} onClick={() => stepBlock(item.id, -1)}>
                            <ArrowUp aria-hidden="true" />
                          </Button>
                          <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`Move ${sectionName(item)} down`} onClick={() => stepBlock(item.id, 1)}>
                            <ArrowDown aria-hidden="true" />
                          </Button>
                        </li>
                      ))
                    : settings.blocks.map((block, index) => (
                        <li key={index}>
                          <button type="button" className={cn("w-full truncate rounded px-1 py-1 text-left text-sm", selected === `page:${index}` && "bg-primary/15")} onClick={() => setSelected(`page:${index}`)}>
                            {blockName(block)}
                          </button>
                        </li>
                      ))}
                </ul>
                {!isHome && settings.blocks.length === 0 && <p className="text-sm text-muted">Nothing added to this page yet.</p>}
              </Group>
            )}

            {panel === "page" && (
              <>
                {isHome ? (
                  <TopBandPanel {...panelProps} />
                ) : (
                  <>
                    <Group title={currentPage.label} hint={ownPage ? "A page you made." : "Change the wording, or hide this page."}>
                      {ownPage ? (
                        <>
                          <Toggle label="Visible on your website" checked={ownPage.live} onChange={(live) => setPageLive(ownPage, live)} />
                          <Link href={`/dashboard/pages/${ownPage.id}`} className="text-sm text-secondary hover:underline">
                            Write this page&apos;s text
                          </Link>
                        </>
                      ) : (
                        <>
                          <Field label="Page title" hint="Leave empty for the standard title.">
                            <Input maxLength={80} value={settings.title} onChange={(event) => patchPage(pageKey, { title: event.target.value })} />
                          </Field>
                          <Field label="Page description">
                            <Textarea rows={2} maxLength={240} value={settings.description} onChange={(event) => patchPage(pageKey, { description: event.target.value })} />
                          </Field>
                          <Toggle label="Hide this page from the website" checked={settings.hidden} onChange={(hidden) => patchPage(pageKey, { hidden })} />
                        </>
                      )}
                    </Group>
                    <Group title="Search and sharing" hint="How this page appears on Google and in shared links.">
                      <Field label="Search title">
                        <Input maxLength={70} value={settings.seoTitle} onChange={(event) => patchPage(pageKey, { seoTitle: event.target.value })} />
                      </Field>
                      <Field label="Search description">
                        <Textarea rows={2} maxLength={170} value={settings.seoDescription} onChange={(event) => patchPage(pageKey, { seoDescription: event.target.value })} />
                      </Field>
                    </Group>
                  </>
                )}
                <Group title="Add a page">
                  <NewPageForm
                    onCreated={(page) => {
                      setOwnPages((current) => [...current, page]);
                      changePage(page.slug);
                    }}
                  />
                </Group>
              </>
            )}
            {panel === "menu" && <MenuPanel {...panelProps} pages={pages} />}
            {panel === "theme" && <ThemePanel {...panelProps} />}
            {panel === "design" && <DesignPanel {...panelProps} />}
            {panel === "starter" && <TemplatesPanel values={values} onApply={(next) => commit(() => next)} />}
            {panel === "header" && <HeaderPanel {...panelProps} />}
            {panel === "extras" && <ExtrasPanel {...panelProps} />}
            {panel === "features" && <FeaturesPanel {...panelProps} embedCode={embedCode} />}
            {panel === "history" && <HistoryPanel values={values} onRestore={(next) => commit(() => next)} />}
            {panel === "advanced" && <AdvancedPanel {...panelProps} />}
          </aside>
        )}

        <div ref={stage} className={cn("min-w-0 bg-background p-4", zoom === "fit" ? "overflow-hidden" : "overflow-auto")}>
          <div className="mx-auto overflow-hidden rounded-lg border border-border-strong shadow-2xl" style={{ width: DEVICES[device].width * scale.factor, height: scale.height * scale.factor }}>
            <iframe ref={frame} key={currentPage.path} src={`${PREVIEW_PREFIX}${currentPage.path}`} title="Website preview" className="origin-top-left border-0 bg-background" style={{ width: DEVICES[device].width, height: scale.height, transform: `scale(${scale.factor})` }} />
          </div>
        </div>

        {!viewing && (
          <aside aria-label="Settings" className="grid content-start gap-3 overflow-y-auto border-l border-border bg-surface p-3">
            {!selected ? (
              <div className="grid gap-2 text-sm text-muted">
                <p>Select something on the page to change it.</p>
                <p className="text-xs">
                  Shortcuts: <kbd>Delete</kbd> removes, <kbd>Ctrl+D</kbd> copies, <kbd>Esc</kbd> deselects, <kbd>Ctrl+Z</kbd> undoes.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-1">
                  <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{selected === "header" ? "Header" : selected === "footer" ? "Footer" : selected === "hero" ? "Top band" : selectedBlock ? blockName(selectedBlock) : section ? sectionName(section) : ""}</h2>
                  <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Close settings" onClick={() => setSelected(null)}>
                    <X aria-hidden="true" />
                  </Button>
                </div>
                {(selected === "header" || selected === "footer") && <HeaderPanel {...panelProps} />}
                {selected === "hero" && <TopBandPanel {...panelProps} />}
                {selectedBlock && (
                  <>
                    <BlockFields key={selected} block={selectedBlock} onChange={(block) => updateBlock(selected, () => block)} />
                    <BlockStyleFields style={selectedBlock.style} onPage={!section} onChange={(style) => updateBlock(selected, (block) => ({ ...block, style }))} />
                  </>
                )}
                {section && !section.block && selected !== "hero" && (
                  <>
                    <Field label="Heading" hint="Leave empty for the standard heading.">
                      <Input maxLength={60} value={section.title} onChange={(event) => updateSection(section.id, { title: event.target.value })} />
                    </Field>
                    <VisibilityFields value={section} onChange={(patch) => updateSection(section.id, patch)} />
                  </>
                )}
                {section && selected !== "hero" && (
                  <Field label="Position on the page">
                    <Select value={sectionColumn(section)} onChange={(event) => commit((current) => ({ ...current, homepage: moveSection(current.homepage, section.id, event.target.value as SectionColumn, null) }))}>
                      {Object.entries(SECTION_COLUMNS).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                {selectedBlock && (
                  <div className="grid gap-2 border-t border-border pt-3">
                    {savingName === null ? (
                      <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => setSavingName(blockName(selectedBlock))}>
                        <BookmarkPlus aria-hidden="true" /> Save for reuse
                      </Button>
                    ) : (
                      <form
                        className="flex gap-1"
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (savingName.trim()) saveSection(savingName.trim());
                        }}
                      >
                        <Input aria-label="Saved section name" maxLength={60} value={savingName} onChange={(event) => setSavingName(event.target.value)} />
                        <Button type="submit" variant="secondary" size="sm">
                          Save
                        </Button>
                      </form>
                    )}
                    <Field label="Copy to another page">
                      <Select
                        value=""
                        onChange={(event) => {
                          if (event.target.value) copyToPage(event.target.value);
                        }}
                      >
                        <option value="">Choose a page</option>
                        {pages
                          .filter((page) => page.key !== pageKey)
                          .map((page) => (
                            <option key={page.key} value={page.key}>
                              {page.label}
                            </option>
                          ))}
                      </Select>
                    </Field>
                    {copiedTo?.id === selected && (
                      <p aria-live="polite" className="text-xs text-success">
                        Copied to {copiedTo.label}.
                      </p>
                    )}
                  </div>
                )}
                {(section || pageBlock) && selected !== "hero" && (
                  <Button type="button" variant="ghost" size="sm" className="w-fit text-danger" onClick={() => removeSection(selected)}>
                    <Trash2 aria-hidden="true" /> {selectedBlock ? "Delete" : "Hide this section"}
                  </Button>
                )}
              </>
            )}
          </aside>
        )}
      </div>
    </div>
    </>
  );
}

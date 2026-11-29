"use client";

import { ArrowDown, ArrowUp, Copy, GripVertical, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { PREVIEW_PREFIX } from "@/lib/preview";

/** A section the builder can move or remove. The header, footer and top band stay put. */
const isFixed = (id: string) => id === "header" || id === "footer" || id === "hero";

const STYLES = `
html[data-builder="edit"] [data-builder-id] { cursor: pointer; }
html[data-builder="edit"] [data-builder-id]:hover { outline: 2px dashed var(--primary); outline-offset: 2px; }
html[data-builder="edit"] [data-builder-id].builder-selected { outline: 2px solid var(--primary); outline-offset: 2px; }
html[data-builder="edit"] [data-builder-zone]:empty { min-height: 5rem; border: 2px dashed var(--border-strong); border-radius: 0.5rem; }
html[data-builder="edit"] [data-builder-zone]:empty::after { display: grid; place-items: center; height: 5rem; content: "Drop a section here"; color: var(--muted-foreground); font-size: 0.875rem; }
html[data-builder="edit"] [data-field]:empty::before { content: "Click to add text"; color: var(--muted-foreground); }
[data-field][contenteditable] { outline: 2px solid var(--secondary); outline-offset: 2px; cursor: text; }
`;

function send(message: Record<string, unknown>) {
  window.parent.postMessage({ source: "auvyra-canvas", ...message }, window.location.origin);
}

/**
 * Runs inside the canvas, on the real page, and only in the builder. It reports
 * what happens here to the editor around it, which owns the design and saves it.
 * Opened in its own tab, or switched to Preview, it stays out of the way, so the
 * draft can be clicked through like a visitor would.
 */
export function BuilderBridge() {
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(null);
  const [box, setBox] = useState<CSSProperties | null>(null);
  const [line, setLine] = useState<CSSProperties | null>(null);
  const editing = useRef(false);
  const mode = useRef<"edit" | "view">("edit");
  const [viewing, setViewing] = useState(false);
  const [standalone, setStandalone] = useState(false);

  const setMode = useCallback((next: "edit" | "view") => {
    mode.current = next;
    document.documentElement.dataset.builder = next;
    setViewing(next === "view");
  }, []);

  const find = (id: string) => document.querySelector<HTMLElement>(`[data-builder-id="${CSS.escape(id)}"]`);

  const place = useCallback(() => {
    document.querySelectorAll(".builder-selected").forEach((element) => element.classList.remove("builder-selected"));
    const element = selected ? find(selected) : null;
    if (!element) return setBox(null);
    element.classList.add("builder-selected");
    const rect = element.getBoundingClientRect();
    setBox({ top: Math.max(4, rect.top - 36), left: Math.max(4, rect.right - 148) });
  }, [selected]);

  useEffect(() => {
    const frame = requestAnimationFrame(place);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [place]);

  useEffect(() => {
    const style = document.createElement("style");
    style.textContent = STYLES;
    document.head.append(style);

    const startEditing = (field: HTMLElement, id: string) => {
      field.contentEditable = "plaintext-only";
      field.focus();
      editing.current = true;
      const report = () => send({ type: "edit", id, field: field.dataset.field, value: field.textContent ?? "" });
      field.addEventListener("input", report);
      field.addEventListener(
        "blur",
        () => {
          field.removeEventListener("input", report);
          field.removeAttribute("contenteditable");
          editing.current = false;
          send({ type: "edit-done" });
        },
        { once: true },
      );
    };

    // Nothing on the canvas navigates or submits. Clicking chooses what to edit.
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (mode.current === "view") {
        // Stay on the draft: a plain link would leave for the published page.
        const link = target.closest<HTMLAnchorElement>("a[href]");
        if (link?.origin === window.location.origin && !link.pathname.startsWith(PREVIEW_PREFIX) && !link.hash) {
          event.preventDefault();
          event.stopPropagation();
          router.push(`${PREVIEW_PREFIX}${link.pathname}${link.search}`);
        }
        return;
      }
      if (target.closest("[data-builder-toolbar]") || target.closest("[contenteditable]")) return;
      event.preventDefault();
      event.stopPropagation();
      const section = target.closest<HTMLElement>("[data-builder-id]");
      if (!section?.dataset.builderId) {
        setSelected(null);
        send({ type: "select", id: null });
        return;
      }
      const id = section.dataset.builderId;
      setSelected(id);
      send({ type: "select", id });
      const field = target.closest<HTMLElement>("[data-field]");
      if (field) startEditing(field, id);
    };

    // Forms stay inert, so testing a design cannot send a real message.
    const onSubmit = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };

    const dropPoint = (event: DragEvent) => {
      if (mode.current === "view") return null;
      const zone = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-builder-zone]") ?? null;
      if (!zone) return null;
      const sections = [...zone.querySelectorAll<HTMLElement>(":scope > [data-builder-id]")];
      const before = sections.find((section) => {
        const rect = section.getBoundingClientRect();
        return event.clientY < rect.top + rect.height / 2;
      });
      return { zone, before, sections };
    };

    const onDragOver = (event: DragEvent) => {
      const point = dropPoint(event);
      if (!point) return setLine(null);
      event.preventDefault();
      const rect = point.zone.getBoundingClientRect();
      const last = point.sections.at(-1)?.getBoundingClientRect();
      const top = point.before ? point.before.getBoundingClientRect().top - 4 : last ? last.bottom + 4 : rect.top;
      setLine({ top, left: rect.left, width: rect.width });
    };

    const onDrop = (event: DragEvent) => {
      const point = dropPoint(event);
      setLine(null);
      if (!point) return;
      event.preventDefault();
      const payload = event.dataTransfer?.getData("text/plain");
      if (payload) send({ type: "drop", payload, zone: point.zone.dataset.builderZone, beforeId: point.before?.dataset.builderId ?? null });
    };

    const onMessage = (event: MessageEvent<{ source?: string; type?: string; id?: string | null; mode?: "edit" | "view" }>) => {
      if (event.origin !== window.location.origin || event.data?.source !== "auvyra-builder") return;
      if (event.data.type === "mode" && event.data.mode) {
        setMode(event.data.mode);
        if (event.data.mode === "view") setSelected(null);
      }
      if (event.data.type === "refresh" && !editing.current) router.refresh();
      if (event.data.type === "select") setSelected(event.data.id ?? null);
    };

    // Focus sits in here after a click, and the editor's shortcuts should still work.
    const onKeyDown = (event: KeyboardEvent) => {
      if (mode.current === "view" || editing.current) return;
      const control = event.ctrlKey || event.metaKey;
      const shortcut = ["Delete", "Backspace", "Escape"].includes(event.key) || (control && ["d", "z"].includes(event.key.toLowerCase()));
      if (!shortcut) return;
      event.preventDefault();
      send({ type: "key", key: event.key, control, shift: event.shiftKey });
    };

    const onDragLeave = () => setLine(null);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("submit", onSubmit, true);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("message", onMessage);
    const start = setTimeout(() => {
      const alone = window.parent === window;
      setMode(alone ? "view" : "edit");
      setStandalone(alone);
      if (!alone) send({ type: "ready" });
    }, 0);
    return () => {
      clearTimeout(start);
      style.remove();
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("message", onMessage);
    };
  }, [router, setMode]);

  // A refresh replaces the page around the selection, so its position has to be found again.
  useEffect(() => {
    const observer = new MutationObserver(() => place());
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [place]);

  const buttonClass = "grid size-7 place-items-center rounded text-white hover:bg-white/20";

  return (
    <>
      {standalone && (
        <p className="fixed bottom-20 left-1/2 z-[100] flex -translate-x-1/2 items-center gap-3 rounded-full bg-black/90 px-4 py-2 text-sm whitespace-nowrap text-white shadow-lg">
          Viewing your draft. Forms are switched off.
          <Link href="/builder" className="underline underline-offset-2">
            Back to the builder
          </Link>
        </p>
      )}
      {line && <div aria-hidden="true" className="pointer-events-none fixed z-[100] h-1 rounded-full bg-primary shadow-[0_0_8px_var(--primary)]" style={line} />}
      {!viewing && box && selected && !isFixed(selected) && (
        <div data-builder-toolbar className="fixed z-[100] flex items-center gap-0.5 rounded-md bg-black/90 p-0.5 shadow-lg" style={box}>
          <span
            draggable
            role="img"
            aria-label="Drag to move"
            onDragStart={(event) => event.dataTransfer.setData("text/plain", JSON.stringify({ kind: "move", id: selected }))}
            className={`${buttonClass} cursor-grab`}
          >
            <GripVertical className="size-4" aria-hidden="true" />
          </span>
          <button type="button" aria-label="Move up" className={buttonClass} onClick={() => send({ type: "action", action: "up", id: selected })}>
            <ArrowUp className="size-4" aria-hidden="true" />
          </button>
          <button type="button" aria-label="Move down" className={buttonClass} onClick={() => send({ type: "action", action: "down", id: selected })}>
            <ArrowDown className="size-4" aria-hidden="true" />
          </button>
          <button type="button" aria-label="Duplicate" className={buttonClass} onClick={() => send({ type: "action", action: "duplicate", id: selected })}>
            <Copy className="size-4" aria-hidden="true" />
          </button>
          <button type="button" aria-label="Delete" className={buttonClass} onClick={() => send({ type: "action", action: "remove", id: selected })}>
            <Trash2 className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}

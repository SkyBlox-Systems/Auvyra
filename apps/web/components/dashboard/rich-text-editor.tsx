"use client";

import { Button, cn, Input } from "@auvyra/ui";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  Code,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  type LucideIcon,
  Quote,
  Redo2,
  Strikethrough,
  Undo2,
} from "lucide-react";
import { useState, type KeyboardEvent } from "react";

function ToolbarButton({
  icon: Icon,
  label,
  active,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      // Keeps focus and the selection in the editor. Keyboard users still reach the button.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn(
        "grid size-8 place-items-center rounded-sm text-muted transition-colors hover:bg-elevated hover:text-foreground disabled:opacity-40",
        active && "bg-primary/20 text-secondary",
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
    </button>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const [prompt, setPrompt] = useState<"link" | "image" | null>(null);
  const [url, setUrl] = useState("");
  const [invalid, setInvalid] = useState(false);

  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      strike: current.isActive("strike"),
      code: current.isActive("code"),
      h2: current.isActive("heading", { level: 2 }),
      h3: current.isActive("heading", { level: 3 }),
      bullets: current.isActive("bulletList"),
      numbers: current.isActive("orderedList"),
      quote: current.isActive("blockquote"),
      link: current.isActive("link"),
      canUndo: current.can().undo(),
      canRedo: current.can().redo(),
    }),
  });

  function open(kind: "link" | "image") {
    setUrl(kind === "link" ? (editor.getAttributes("link").href ?? "") : "");
    setInvalid(false);
    setPrompt(kind);
  }

  function apply() {
    const value = url.trim();
    if (prompt === "link" && !value) {
      editor.chain().focus().unsetLink().run();
      setPrompt(null);
      return;
    }
    const allowed = prompt === "link" ? /^(https?:\/\/|mailto:)/i : /^https?:\/\//i;
    if (!allowed.test(value) || !URL.canParse(value)) {
      setInvalid(true);
      return;
    }
    if (prompt === "link") editor.chain().focus().extendMarkRange("link").setLink({ href: value }).run();
    else editor.chain().focus().setImage({ src: value }).run();
    setPrompt(null);
  }

  function onPromptKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      apply();
    }
    if (event.key === "Escape") setPrompt(null);
  }

  return (
    <div className="sticky top-16 z-10 border-b border-border bg-surface/95 backdrop-blur">
      <div role="toolbar" aria-label="Formatting" className="flex flex-wrap gap-0.5 p-1.5">
        <ToolbarButton icon={Bold} label="Bold" active={state.bold} onClick={() => editor.chain().focus().toggleBold().run()} />
        <ToolbarButton icon={Italic} label="Italic" active={state.italic} onClick={() => editor.chain().focus().toggleItalic().run()} />
        <ToolbarButton icon={Strikethrough} label="Strikethrough" active={state.strike} onClick={() => editor.chain().focus().toggleStrike().run()} />
        <ToolbarButton icon={Code} label="Inline code" active={state.code} onClick={() => editor.chain().focus().toggleCode().run()} />
        <span className="mx-1 w-px self-stretch bg-border" aria-hidden="true" />
        <ToolbarButton icon={Heading2} label="Heading" active={state.h2} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} />
        <ToolbarButton icon={Heading3} label="Subheading" active={state.h3} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} />
        <ToolbarButton icon={List} label="Bulleted list" active={state.bullets} onClick={() => editor.chain().focus().toggleBulletList().run()} />
        <ToolbarButton icon={ListOrdered} label="Numbered list" active={state.numbers} onClick={() => editor.chain().focus().toggleOrderedList().run()} />
        <ToolbarButton icon={Quote} label="Quote" active={state.quote} onClick={() => editor.chain().focus().toggleBlockquote().run()} />
        <span className="mx-1 w-px self-stretch bg-border" aria-hidden="true" />
        <ToolbarButton icon={Link2} label="Link" active={state.link} onClick={() => open("link")} />
        <ToolbarButton icon={ImagePlus} label="Image from URL" onClick={() => open("image")} />
        <span className="mx-1 w-px self-stretch bg-border" aria-hidden="true" />
        <ToolbarButton icon={Undo2} label="Undo" disabled={!state.canUndo} onClick={() => editor.chain().focus().undo().run()} />
        <ToolbarButton icon={Redo2} label="Redo" disabled={!state.canRedo} onClick={() => editor.chain().focus().redo().run()} />
      </div>
      {prompt && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border p-2">
          <Input
            autoFocus
            type="url"
            aria-label={prompt === "link" ? "Link address" : "Image address"}
            aria-invalid={invalid}
            className="h-8 min-w-0 flex-1"
            placeholder={prompt === "link" ? "https://example.com (blank removes the link)" : "https://example.com/image.jpg"}
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              setInvalid(false);
            }}
            onKeyDown={onPromptKey}
          />
          <Button type="button" size="sm" onClick={apply}>
            Apply
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setPrompt(null)}>
            Cancel
          </Button>
          {invalid && <p className="w-full text-xs text-danger">Enter a full address starting with https://</p>}
        </div>
      )}
    </div>
  );
}

export function RichTextEditor({ value, onChange, label }: { value: string; onChange: (html: string) => void; label: string }) {
  const editor = useEditor({
    immediatelyRender: false,
    content: value,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
        link: { openOnClick: false, protocols: ["http", "https", "mailto"] },
      }),
      Image,
      Placeholder.configure({ placeholder: "Start writing…" }),
    ],
    editorProps: {
      attributes: { class: "prose-docs min-h-80 p-4 outline-none", "aria-label": label, role: "textbox", "aria-multiline": "true" },
    },
    onUpdate: ({ editor: current }) => onChange(current.getHTML()),
  });

  return (
    <div className="rounded-md border border-border-strong bg-background focus-within:border-secondary">
      {editor ? <Toolbar editor={editor} /> : <div className="h-11 border-b border-border" />}
      <EditorContent editor={editor} />
    </div>
  );
}

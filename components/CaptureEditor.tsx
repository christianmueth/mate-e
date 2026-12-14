"use client";

import { useRef, useState, type ReactNode } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import Image from "@tiptap/extension-image";
import { Placeholder } from "@tiptap/extension-placeholder";
import { upload } from "@vercel/blob/client";
import { toast } from "sonner";
import { promptDialog } from "@/components/AppDialog";

/**
 * Word-processor editor for capture briefings: paragraph styles, fonts and sizes, bold,
 * italic, underline, strikethrough, colors, highlight, lists, alignment, quotes, links and
 * images. Images are uploaded to Blob storage (button, paste or drop). Emits HTML.
 */

const FONTS = [
  { label: "Default font", value: "" },
  { label: "Sans serif", value: "Arial, Helvetica, sans-serif" },
  { label: "Serif", value: "Georgia, 'Times New Roman', serif" },
  { label: "Monospace", value: "ui-monospace, Menlo, Consolas, monospace" },
  { label: "Rounded", value: "'Trebuchet MS', Verdana, sans-serif" },
];
const SIZES = ["", "12px", "14px", "16px", "18px", "20px", "24px", "30px", "36px"];
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export async function uploadCaptureImage(file: File) {
  if (!file.type.startsWith("image/")) throw new Error("That file isn't an image.");
  if (file.size > MAX_IMAGE_BYTES) throw new Error("Images can be up to 10MB.");
  const safeName = (file.name || "image.png").replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-80);
  const blob = await upload(`uploads/images/${Date.now()}-${safeName}`, file, { access: "public", handleUploadUrl: "/api/blob-upload" });
  return blob.url;
}

export default function CaptureEditor({ initialHtml, onChange, onSave }: { initialHtml: string; onChange: (html: string) => void; onSave?: () => void }) {
  const [uploading, setUploading] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef(onSave);
  saveRef.current = onSave;

  async function insertImages(editor: Editor, files: File[], at?: number) {
    for (const file of files.filter((item) => item.type.startsWith("image/"))) {
      setUploading((count) => count + 1);
      try {
        const src = await uploadCaptureImage(file);
        const chain = editor.chain().focus();
        (at !== undefined ? chain.insertContentAt(at, { type: "image", attrs: { src, alt: file.name } }) : chain.setImage({ src, alt: file.name })).run();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Couldn't add that image.");
      } finally {
        setUploading((count) => count - 1);
      }
    }
  }

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true, defaultProtocol: "https" } }),
      TextStyle,
      FontFamily,
      FontSize,
      Color,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Image.configure({ allowBase64: false }),
      Placeholder.configure({ placeholder: "Write your capture briefing…" }),
    ],
    content: initialHtml,
    editorProps: {
      attributes: { class: "capture-doc min-h-[55vh] px-5 py-4 outline-none", "aria-label": "Capture text" },
      handlePaste: (view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith("image/"));
        if (!files.length || !editorRef.current) return false;
        void insertImages(editorRef.current, files);
        return true;
      },
      handleDrop: (view, event) => {
        const files = Array.from(event.dataTransfer?.files ?? []).filter((file) => file.type.startsWith("image/"));
        if (!files.length || !editorRef.current) return false;
        event.preventDefault();
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        void insertImages(editorRef.current, files, pos);
        return true;
      },
      handleKeyDown: (_view, event) => {
        if (event.key === "s" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          saveRef.current?.();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: current }) => onChange(current.getHTML()),
  });
  const editorRef = useRef<Editor | null>(null);
  editorRef.current = editor;

  const selected = useEditorState({
    editor,
    selector: ({ editor: current }) => (current ? readState(current) : null),
  });

  // The selector can stay null until the first transaction after the editor is created,
  // so read the formatting directly in that case instead of waiting on it.
  const state = selected ?? (editor ? readState(editor) : null);

  if (!editor || !state) {
    return <div className="min-h-[60vh] animate-pulse rounded-xl border border-slate-200 bg-slate-50" />;
  }

  const chain = () => editor.chain().focus();

  async function setLink() {
    const previous = (editor!.getAttributes("link") as { href?: string }).href ?? "";
    const value = await promptDialog({
      title: previous ? "Edit link" : "Add link",
      message: previous ? "Leave the address empty to remove the link." : undefined,
      label: "Link address",
      defaultValue: previous,
      placeholder: "https://example.com",
      inputType: "url",
      confirmLabel: previous ? "Save link" : "Add link",
    });
    if (value === null) return;
    const href = value.trim();
    if (!href) chain().extendMarkRange("link").unsetLink().run();
    else chain().extendMarkRange("link").setLink({ href: /^(https?:|mailto:)/i.test(href) ? href : `https://${href}` }).run();
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-300 focus-within:border-slate-900">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50 px-2 py-1.5" role="toolbar" aria-label="Formatting">
        <ToolButton label="Undo" onClick={() => chain().undo().run()} disabled={!state.canUndo}>↶</ToolButton>
        <ToolButton label="Redo" onClick={() => chain().redo().run()} disabled={!state.canRedo}>↷</ToolButton>
        <Divider />
        <select
          aria-label="Paragraph style"
          value={state.block}
          onChange={(event) => {
            const value = event.target.value;
            if (value === "p") chain().setParagraph().run();
            else chain().setHeading({ level: Number(value.slice(1)) as 1 | 2 | 3 }).run();
          }}
          className={selectClass}
        >
          <option value="p">Normal text</option>
          <option value="h1">Heading 1</option>
          <option value="h2">Heading 2</option>
          <option value="h3">Heading 3</option>
        </select>
        <select
          aria-label="Font"
          value={FONTS.some((font) => font.value === state.font) ? state.font : ""}
          onChange={(event) => (event.target.value ? chain().setFontFamily(event.target.value).run() : chain().unsetFontFamily().run())}
          className={`${selectClass} w-32`}
        >
          {FONTS.map((font) => <option key={font.label} value={font.value}>{font.label}</option>)}
        </select>
        <select
          aria-label="Font size"
          value={SIZES.includes(state.size) ? state.size : ""}
          onChange={(event) => (event.target.value ? chain().setFontSize(event.target.value).run() : chain().unsetFontSize().run())}
          className={`${selectClass} w-20`}
        >
          {SIZES.map((size) => <option key={size || "default"} value={size}>{size ? size.replace("px", "") : "Size"}</option>)}
        </select>
        <Divider />
        <ToolButton label="Bold (Ctrl+B)" active={state.bold} onClick={() => chain().toggleBold().run()}><b>B</b></ToolButton>
        <ToolButton label="Italic (Ctrl+I)" active={state.italic} onClick={() => chain().toggleItalic().run()}><i className="font-serif">I</i></ToolButton>
        <ToolButton label="Underline (Ctrl+U)" active={state.underline} onClick={() => chain().toggleUnderline().run()}><u>U</u></ToolButton>
        <ToolButton label="Strikethrough" active={state.strike} onClick={() => chain().toggleStrike().run()}><s>S</s></ToolButton>
        <label title="Text color" className="flex h-8 w-8 cursor-pointer flex-col items-center justify-center rounded-md hover:bg-slate-200">
          <span className="text-sm font-semibold leading-none text-slate-800">A</span>
          <span className="mt-0.5 h-1 w-4 rounded" style={{ backgroundColor: state.color }} />
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(state.color) ? state.color : "#0f172a"} onChange={(event) => chain().setColor(event.target.value).run()} className="sr-only" aria-label="Text color" />
        </label>
        <ToolButton label="Highlight" active={state.highlight} onClick={() => chain().toggleHighlight({ color: "#fef08a" }).run()}>
          <span className="rounded bg-yellow-200 px-1 text-xs font-semibold">H</span>
        </ToolButton>
        <Divider />
        <ToolButton label="Bulleted list" active={state.bullet} onClick={() => chain().toggleBulletList().run()}>•≡</ToolButton>
        <ToolButton label="Numbered list" active={state.ordered} onClick={() => chain().toggleOrderedList().run()}>1≡</ToolButton>
        <ToolButton label="Quote" active={state.quote} onClick={() => chain().toggleBlockquote().run()}>❝</ToolButton>
        <Divider />
        {(["left", "center", "right", "justify"] as const).map((align) => (
          <ToolButton key={align} label={`Align ${align}`} active={state.align === align} onClick={() => chain().setTextAlign(align).run()}>
            <AlignIcon align={align} />
          </ToolButton>
        ))}
        <Divider />
        <ToolButton label="Link" active={state.link} onClick={() => void setLink()}>🔗</ToolButton>
        <ToolButton label="Insert image" onClick={() => fileRef.current?.click()} disabled={uploading > 0}>🖼</ToolButton>
        <ToolButton label="Horizontal line" onClick={() => chain().setHorizontalRule().run()}>―</ToolButton>
        <ToolButton label="Clear formatting" onClick={() => chain().unsetAllMarks().clearNodes().run()}>⌫</ToolButton>
        {uploading ? <span className="ml-1 text-xs text-slate-500">Uploading image…</span> : null}
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          className="hidden"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            void insertImages(editor, files);
          }}
        />
      </div>
      <EditorContent editor={editor} className="bg-white" />
    </div>
  );
}

function readState(current: Editor) {
  const style = current.getAttributes("textStyle") as { fontFamily?: string; fontSize?: string; color?: string };
  return {
    block: current.isActive("heading", { level: 1 }) ? "h1" : current.isActive("heading", { level: 2 }) ? "h2" : current.isActive("heading", { level: 3 }) ? "h3" : "p",
    font: style.fontFamily ?? "",
    size: style.fontSize ?? "",
    color: style.color ?? "#0f172a",
    bold: current.isActive("bold"),
    italic: current.isActive("italic"),
    underline: current.isActive("underline"),
    strike: current.isActive("strike"),
    highlight: current.isActive("highlight"),
    bullet: current.isActive("bulletList"),
    ordered: current.isActive("orderedList"),
    quote: current.isActive("blockquote"),
    link: current.isActive("link"),
    align: (["center", "right", "justify"] as const).find((value) => current.isActive({ textAlign: value })) ?? "left",
    canUndo: current.can().undo(),
    canRedo: current.can().redo(),
  };
}

function ToolButton({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={`flex h-8 min-w-8 items-center justify-center rounded-md px-1.5 text-sm text-slate-800 hover:bg-slate-200 disabled:opacity-30 ${active ? "bg-slate-200 text-slate-950" : ""}`}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <span className="mx-0.5 h-5 w-px bg-slate-300" aria-hidden />;
}

function AlignIcon({ align }: { align: "left" | "center" | "right" | "justify" }) {
  const widths = align === "justify" ? [14, 14, 14] : [14, 9, 12];
  return (
    <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden>
      {widths.map((width, index) => {
        const x = align === "left" || align === "justify" ? 1 : align === "right" ? 15 - width : (16 - width) / 2;
        return <rect key={index} x={x} y={2 + index * 4} width={width} height="1.6" rx="0.8" fill="currentColor" />;
      })}
    </svg>
  );
}

const selectClass = "h-8 rounded-md border border-slate-300 bg-white px-1.5 text-xs text-slate-800 outline-none focus:border-slate-900";

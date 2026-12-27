"use client";

import { upload } from "@vercel/blob/client";
import { useRef, useState } from "react";
import { toast } from "sonner";
import type { SlideImage } from "@/lib/presentationContent";

const field = "w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900";
const dark = "shrink-0 rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50";
const light = "shrink-0 rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50";

/** A picture file's size in pixels, read in the browser. */
function measure(file: File) {
  return new Promise<{ width: number; height: number }>((resolve) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { resolve({ width: image.naturalWidth || 1600, height: image.naturalHeight || 900 }); URL.revokeObjectURL(url); };
    image.onerror = () => { resolve({ width: 1600, height: 900 }); URL.revokeObjectURL(url); };
    image.src = url;
  });
}

/** A JPEG copy at most 2000 pixels across, small enough to send to the app directly. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  context.fillStyle = "#fff"; // transparent areas turn white rather than black
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.85, 0.7, 0.55]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size < 3.8 * 1024 * 1024) return blob;
  }
  throw new Error("too large");
}

/**
 * The picture tools for one slide: upload your own, find a free-to-use photo (and another, and
 * another), make an AI picture from a description, or take the picture off.
 */
export default function PicturePanel({ slideNumber, title, image, imageStyle, onSet, onClose, heading }: {
  slideNumber: number;
  title: string;
  image: SlideImage | null;
  imageStyle?: string;
  onSet: (image: SlideImage | null) => void;
  onClose: () => void;
  /** The panel's name, when it inserts a picture rather than setting the slide's own. */
  heading?: string;
}) {
  const [query, setQuery] = useState(title.slice(0, 80));
  const [prompt, setPrompt] = useState(title ? `An illustration of: ${title}` : "");
  const [busy, setBusy] = useState<"photo" | "draw" | "upload" | null>(null);
  const seen = useRef<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  async function ask(kind: "photo" | "draw") {
    if (busy) return;
    setBusy(kind);
    try {
      const response = await fetch("/api/presentations/picture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(kind === "photo" ? { kind: "photo", query, exclude: seen.current } : { kind: "illustration", prompt, style: imageStyle }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; image?: SlideImage & { source?: string }; error?: string } | null;
      if (!response.ok || !data?.ok || !data.image) throw new Error(data?.error || "Couldn't get a picture.");
      if (data.image.source) seen.current = [...seen.current, data.image.source].slice(-20);
      const { source: _source, ...picture } = data.image;
      void _source;
      onSet(picture);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't get a picture.");
    } finally {
      setBusy(null);
    }
  }

  async function uploadFile(file: File) {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      toast.error("Choose a PNG, JPEG, WebP or GIF picture.");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast.error("That picture is over 15 MB.");
      return;
    }
    setBusy("upload");
    try {
      const safeName = file.name.replace(/[^a-z0-9._-]+/gi, "-").slice(-80) || "picture";
      const alt = file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 100);
      try {
        const [blob, size] = await Promise.all([upload(`uploads/images/${Date.now()}-${safeName}`, file, { access: "public", handleUploadUrl: "/api/blob-upload" }), measure(file)]);
        onSet({ url: blob.url, ...size, alt });
      } catch {
        // The upload store refused: send a smaller copy for Mate-E to keep itself.
        const form = new FormData();
        form.append("file", await shrink(file), `${alt || "picture"}.jpg`);
        const response = await fetch("/api/presentations/picture", { method: "POST", body: form });
        const data = (await response.json().catch(() => null)) as { ok?: boolean; image?: SlideImage; error?: string } | null;
        if (!response.ok || !data?.image) throw new Error(data?.error || "upload failed");
        onSet({ ...data.image, alt: alt || data.image.alt });
      }
    } catch {
      toast.error("Couldn't upload that picture. Try again.");
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <section aria-label={heading ?? `Picture for slide ${slideNumber}`} className="mt-3 rounded-xl border border-teal-200 bg-teal-50/40 p-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-800">{heading ?? `Picture for slide ${slideNumber}`}</h2>
        <button type="button" onClick={onClose} className="rounded-full px-2 py-0.5 text-xs font-medium text-slate-600 hover:text-slate-950">Close</button>
      </div>
      {image?.credit ? <p className="mt-1 text-[11px] text-slate-600">Now: {image.credit}</p> : null}
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <form onSubmit={(event) => { event.preventDefault(); void ask("photo"); }} className="grid gap-1">
          <label htmlFor="picture-query" className="text-xs font-medium text-slate-700">Find a free-to-use photo</label>
          <div className="flex gap-2">
            <input id="picture-query" value={query} onChange={(event) => { setQuery(event.target.value); seen.current = []; }} placeholder="what it shows: city skyline, team meeting…" className={field} />
            <button type="submit" disabled={query.trim().length < 2 || Boolean(busy)} className={dark}>{busy === "photo" ? "Finding…" : seen.current.length ? "Another" : "Find"}</button>
          </div>
        </form>
        <form onSubmit={(event) => { event.preventDefault(); void ask("draw"); }} className="grid gap-1">
          <label htmlFor="picture-prompt" className="text-xs font-medium text-slate-700">Make an AI picture</label>
          <div className="flex gap-2">
            <input id="picture-prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="describe the picture" maxLength={500} className={field} />
            <button type="submit" disabled={prompt.trim().length < 3 || Boolean(busy)} className={dark}>{busy === "draw" ? "Making… (up to a minute)" : "Make"}</button>
          </div>
        </form>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" aria-label="Upload a picture" onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadFile(file); }} />
        <button type="button" onClick={() => fileRef.current?.click()} disabled={Boolean(busy)} className={light}>{busy === "upload" ? "Uploading…" : "Upload your own"}</button>
        {image ? <button type="button" onClick={() => onSet(null)} disabled={Boolean(busy)} className={`${light} text-rose-700`}>Remove picture</button> : null}
      </div>
    </section>
  );
}

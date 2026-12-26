"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { LogoMark } from "@/components/AnimatedLogo";
import { upload } from "@vercel/blob/client";
import { uploadCaptureImage } from "@/components/CaptureEditor";
import { captureHref } from "@/lib/routes";

type IntakeMode = "upload" | "paste" | "write";
type UploadKind = "pdf" | "subtitle" | "video" | "image";

export default function CreateForm({
  defaultGenerationMode = "flashcards",
  lockedGenerationMode,
  currentProjectName,
  output = "briefing",
  onBusyChange,
}: {
  defaultGenerationMode?: "flashcards" | "notes";
  lockedGenerationMode?: "flashcards" | "notes";
  currentProjectName?: string;
  /** What the Capture box makes. A presentation takes notes, documents and pictures, not audio or video. */
  output?: "briefing" | "presentation";
  onBusyChange?: (busy: boolean) => void;
}) {
  const slides = output === "presentation";
  const API_BODY_LIMIT = 4 * 1024 * 1024; // ~4MB body limit for serverless; larger videos will be uploaded to Blob
  const [pending, setPendingState] = useState(false);
  const setPending = (value: boolean) => {
    setPendingState(value);
    onBusyChange?.(value);
  };
  const isMinimalCapture = lockedGenerationMode === "notes";
  const [intakeMode, setIntakeMode] = useState<IntakeMode>("paste");
  const [pasteContent, setPasteContent] = useState("");
  const [writtenContent, setWrittenContent] = useState("");
  const [captureContent, setCaptureContent] = useState("");
  const [uploadKind, setUploadKind] = useState<UploadKind>("pdf");
  const [dropping, setDropping] = useState(false);

  /** Attaches a dropped file through the same input as "Attach file", so it is sent the same way. */
  function attachDropped(files: FileList) {
    const file = files[0];
    const input = uploadRef.current;
    if (!file || !input) return;
    if (!/\.(pptx|pdf|docx|csv|tsv|tab|xlsx|json|srt|vtt|mp4|mov|m4v|webm|mp3|m4a|wav|ogg|png|jpe?g|webp|gif)$/i.test(file.name)) {
      toast.error("That file type isn't supported. Try a PDF, slides, a spreadsheet (CSV or Excel), image, audio, video or subtitles.");
      return;
    }
    if (slides && classifyUploadKind(file) === "video") {
      toast.error(NO_MEDIA);
      return;
    }
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    setUploadName(file.name);
    setUploadKind(classifyUploadKind(file));
    if (files.length > 1) toast("One file at a time, so only the first was attached.");
  }
  const [uploadName, setUploadName] = useState("");
  const [cardCount, setCardCount] = useState(20); // Default 20 cards
  const [generationMode, setGenerationMode] = useState<"flashcards" | "notes">(lockedGenerationMode || defaultGenerationMode);

  // Refs to clear file inputs programmatically
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  const writeRef = useRef<HTMLTextAreaElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  function removeHidden(form: HTMLFormElement, name: string) {
    form.querySelectorAll<HTMLInputElement>(`input[type="hidden"][name="${name}"]`).forEach((el) => el.remove());
  }

  const MAX_FILE_SIZE = 200 * 1024 * 1024; // 200MB limit for PDF/PPTX

  async function uploadViaBlob(file: File, kind: "doc" | "video" | "audio") {
    const safeName = (file.name || `${kind}.bin`).replace(/[^a-zA-Z0-9._-]+/g, "_");
    const pathname = `uploads/${kind}/${Date.now()}-${safeName}`;
    // Data files get a type the upload step allows, whatever the browser guessed (Windows calls CSV "Excel").
    const dataType = { csv: "text/csv", tsv: "text/tab-separated-values", tab: "text/tab-separated-values", json: "application/json", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }[safeName.split(".").pop()?.toLowerCase() ?? ""];
    return upload(pathname, file, {
      ...(dataType ? { contentType: dataType } : {}),
      access: "public",
      handleUploadUrl: "/api/blob-upload",
      multipart: file.size > 10 * 1024 * 1024,
    });
  }

  function looksLikeAudioFile(file: File) {
    const t = (file.type || "").toLowerCase();
    if (t.startsWith("audio/")) return true;
    const nm = (file.name || "").toLowerCase();
    return nm.endsWith(".mp3") || nm.endsWith(".m4a") || nm.endsWith(".wav") || nm.endsWith(".ogg") || nm.endsWith(".webm");
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;

    const form = e.currentTarget;
    if (slides && !captureContent.trim() && !uploadName) {
      toast.error("Add some notes or attach a file to build from.");
      return;
    }
    if (slides && uploadName && uploadKind === "video") {
      toast.error(NO_MEDIA);
      return;
    }

    setPending(true);

    try {
      // Check file sizes for document uploads only (videos can be any size via Blob upload)
      const uploadInput = form.querySelector<HTMLInputElement>('input[name="upload"]');
      const uploadFile = uploadInput?.files?.[0];
      const pdfOrPptx = uploadKind === "pdf" ? uploadFile : null;
      if (pdfOrPptx && pdfOrPptx.size > MAX_FILE_SIZE) {
        throw new Error(`That file is too large (${(pdfOrPptx.size / 1024 / 1024).toFixed(1)}MB). Keep it under 200MB so your project can be prepared reliably.`);
      }
      if (pdfOrPptx && /\.(csv|tsv|tab|xlsx|json)$/i.test(pdfOrPptx.name) && pdfOrPptx.size > 15 * 1024 * 1024) {
        throw new Error("That data file is too large. Keep spreadsheets under 15MB, or send the sheet that matters.");
      }

      // Clear stale hidden fields from older attempts
      ["videoUrl", "videoName", "videoSize", "docUrl", "docName", "audioUrl"].forEach((n) => removeHidden(form, n));

      // Build FormData fresh with only the normalized active input
      const original = new FormData(form);
      const fd = new FormData();
      for (const [k, v] of original.entries()) {
        if (k === "upload" || k === "pasteContent" || k === "writeContent") continue;
        fd.append(k, v);
      }

      // Add card count to form data
      fd.append("cardCount", String(cardCount));

      // The Capture tab has one box plus "Attach file": an attached file is the upload.
      const usingUpload = intakeMode === "upload" || (isMinimalCapture && Boolean(uploadName));

      if (isMinimalCapture) {
        const normalizedCapture = captureContent.trim();
        // Typed notes go with an image; a document, video or captions file replaces them.
        if (normalizedCapture && (!usingUpload || uploadKind === "image")) {
          fd.append("source", normalizedCapture);
        } else if (normalizedCapture) {
          // Beside an attached document, what was typed says what to make of it (focus, charts, audience).
          fd.append("instructions", normalizedCapture);
        }
      }

      if (!isMinimalCapture && intakeMode === "paste") {
        const normalizedPaste = pasteContent.trim();
        if (normalizedPaste) {
          if (looksLikeUrlInput(normalizedPaste)) {
            fd.append("url", normalizedPaste);
          } else {
            fd.append("source", normalizedPaste);
          }
        }
      }

      if (!isMinimalCapture && intakeMode === "write") {
        const normalizedWriting = writtenContent.trim();
        if (normalizedWriting) {
          fd.append("source", normalizedWriting);
        }
      }

      // Images: upload, then the briefing is written from the picture (plus any typed notes)
      // and shows it at the top. The capture form uses the upload kind directly.
      if (uploadKind === "image" && usingUpload) {
        const image = original.get("upload") as File | null;
        if (image && image.size > 0) {
          toast.info("Uploading your image...");
          const ready = slides ? await prepareSlideImage(image) : null;
          fd.append("imageUrl", await uploadCaptureImage(ready?.file ?? image));
          if (ready) {
            fd.append("imageWidth", String(ready.width));
            fd.append("imageHeight", String(ready.height));
          }
          fd.append("imageName", image.name || "image");
        }
      } else if (usingUpload && uploadKind === "pdf") {
        const f = original.get("upload") as File | null;
        if (f && f.size > 0) {
          const sizeMB = f.size / (1024 * 1024);
          const sizeDisplay = sizeMB >= 1 ? `${sizeMB.toFixed(1)}MB` : `${(f.size / 1024).toFixed(0)}KB`;
          toast.info(`Preparing your project material (${sizeDisplay})...`);
          try {
            const blob = await uploadViaBlob(f, "doc");
            fd.append("docUrl", blob.url);
            fd.append("docName", f.name || "document");
            toast.success(slides ? "File ready. Building your slides..." : "Source ready. Building your project...");
          } catch (err: unknown) {
            console.warn("[Client] Blob doc upload failed:", err instanceof Error ? err.message : err);
            if (f.size > API_BODY_LIMIT) {
              throw new Error("We couldn't prepare that document. Please retry; large files need the upload step to finish first.");
            }
            fd.append("upload", f);
          }
        }
      } else if (usingUpload && uploadKind === "subtitle") {
        const s = original.get("upload");
        if (s) fd.append("subtitle", s);
      }

      // Video/audio handling: upload large files to Blob and send URL instead of raw file
      const videoFile = usingUpload && uploadKind === "video"
        ? ((original.get("upload") as File | null) ?? null)
        : null;
      if (videoFile) {
        const actualSize = videoFile.size;
        const sizeMB = actualSize / (1024 * 1024);
        const sizeKB = actualSize / 1024;

        console.log("[Client] Video file detected:", {
          name: videoFile.name,
          type: videoFile.type,
          sizeBytes: actualSize,
          sizeKB: sizeKB.toFixed(2),
          sizeMB: sizeMB.toFixed(2),
          limit: `${(API_BODY_LIMIT / (1024 * 1024)).toFixed(2)}MB`,
          needsBlobUpload: actualSize > API_BODY_LIMIT
        });
        
        const isAudio = looksLikeAudioFile(videoFile);

        if (isAudio) {
          const sizeMB = videoFile.size / (1024 * 1024);
          const sizeKB = videoFile.size / 1024;
          const sizeDisplay = sizeMB >= 1 ? `${sizeMB.toFixed(1)}MB` : `${sizeKB.toFixed(0)}KB`;
          toast.info(`Preparing your audio source (${sizeDisplay})...`);
          const blob = await uploadViaBlob(videoFile, "audio");
          fd.append("audioUrl", blob.url);
          toast.success("Audio ready. Turning it into project guidance...");
        } else if (actualSize > API_BODY_LIMIT) {
          // Upload to Blob for large videos (direct client upload)
          const sizeMB = videoFile.size / (1024 * 1024);
          const sizeKB = videoFile.size / 1024;
          const sizeDisplay = sizeMB >= 1 
            ? `${sizeMB.toFixed(1)}MB` 
            : `${sizeKB.toFixed(0)}KB`;

          console.log("[Client] File size check:", {
            bytes: videoFile.size,
            KB: sizeKB.toFixed(2),
            MB: sizeMB.toFixed(2),
            display: sizeDisplay
          });

          toast.info(`Preparing your video source (${sizeDisplay})...`);

          const blob = await uploadViaBlob(videoFile, "video");

          fd.append("videoUrl", blob.url);
          fd.append("videoName", videoFile.name || "video.mp4");
          toast.success("Video ready. Building project guidance may take a few minutes.");
        } else {
          console.log("[Client] Video small enough, sending directly in request");
          fd.append("video", videoFile);
          toast.info("Reviewing your video and building your project...");
        }
      }

      if (!(usingUpload && uploadKind === "video")) {
        toast.info(slides ? "Building your presentation. This can take up to a minute." : "Writing it. This can take a minute or two.");
      }

      // Route to the appropriate API based on mode
      const apiEndpoint = slides ? "/api/presentations" : generationMode === "flashcards" ? "/api/flashcards" : "/api/study-notes";
      const controller = new AbortController();
      // Vercel functions can run for minutes; still cap client-side waits to avoid “frozen forever”.
      const timeoutMs = 330_000; // 5.5 minutes
      const t = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(apiEndpoint, { method: "POST", body: fd, signal: controller.signal });
      clearTimeout(t);
      if (slides) {
        const data = (await res.json().catch(() => null)) as { ok?: boolean; href?: string; error?: string } | null;
        if (!res.ok || !data?.ok || !data.href) throw new Error(data?.error || "We couldn't build the presentation. Try again in a moment.");
        toast.success("Your presentation is ready.");
        window.location.href = data.href;
        return;
      }
      if (!res.ok) {
        const traceId = res.headers.get("x-quickstud-trace") || null;
        let msg = `Failed to generate (HTTP ${res.status})`;
        let j: { error?: string; code?: string; traceId?: unknown } | null = null;
        try {
          j = await res.json();
          const bodyTrace = j?.traceId ? String(j.traceId) : null;
          const tid = traceId || bodyTrace;
          if (j?.error) msg = `${j.error}${j?.code ? ` [${j.code}]` : ""}${tid ? ` (traceId: ${tid})` : ""}`;
        } catch {}

        const tid = traceId || (j?.traceId ? String(j.traceId) : null);

        // RunPod serverless can queue jobs; when it doesn't start within our route timeout,
        // the API returns a retryable 503 instead of silently creating fallback content.
        if (res.status === 503 && j?.code === "RUNPOD_IN_QUEUE") {
          toast.error(`Project generation is briefly queued. Please retry in about 30 to 60 seconds.${tid ? ` (traceId: ${tid})` : ""}`);
          return;
        }

        if (j?.code === "YT_URL_DISABLED") {
          toast.error(
            `YouTube links are not supported right now. Upload the audio or video file directly, or add captions instead.${tid ? ` (traceId: ${tid})` : ""}`
          );
          return;
        }

        if (j?.code === "SUPADATA_FAILED" || String(j?.code || "").startsWith("SUPADATA_")) {
          toast.error(
            `We couldn't fetch a transcript for that YouTube link. Try uploading the audio, video, or captions directly instead.${tid ? ` (traceId: ${tid})` : ""}`
          );
          return;
        }

        if (res.status === 504) {
          toast.error(`Preparing this project took too long. Please retry in a moment.${tid ? ` (traceId: ${tid})` : ""}`);
          return;
        }

        throw new Error(msg);
      }

      if (generationMode === "notes") {
        // For project briefings, show the result in a viewer
        const data = await res.json();
        if (data.success && data.notes) {
          // Store briefing content in sessionStorage and redirect to a viewer page
          sessionStorage.setItem("latestStudyNotes", JSON.stringify(data));
          toast.success(data.kind ? `Your ${String(data.kind).toLowerCase()} is ready.` : "Your capture is ready.");
          // Saved captures get a permanent link, so they can be reopened from the Capture briefings list.
          window.location.href = data.deckId ? captureHref(data.deckId, data.slug) : "/capture/latest";
        } else {
          throw new Error("We couldn't prepare the capture briefing.");
        }
      } else {
        // For AI checkpoints, use the existing redirect logic
        const location = res.headers.get("Location");
        if (location) {
          toast.success("Your AI checkpoints are ready.");
          window.location.href = location;
        } else {
          toast.success("Your project is ready.");
          window.location.reload();
        }
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") {
        toast.error("This is taking longer than expected. Please retry, or use a smaller file or direct audio upload.");
      } else {
        toast.error((err instanceof Error && err.message) || "We couldn't prepare your project material right now.");
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {isMinimalCapture ? (
        <input type="hidden" name="title" value={buildProjectTitle(captureContent, uploadName, currentProjectName)} />
      ) : null}

      {/* Generation mode selector */}
      {lockedGenerationMode ? null : (
        <div>
          <div className="mt-2 flex gap-3">
            <button
              type="button"
              onClick={() => setGenerationMode("flashcards")}
              className={`flex-1 px-4 py-3 rounded border text-sm font-medium transition-colors ${
                generationMode === "flashcards"
                  ? "bg-black text-white border-black"
                  : "bg-white text-gray-700 border-gray-300 hover:border-gray-400"
              }`}
            >
              AI Checkpoints
            </button>
            <button
              type="button"
              onClick={() => setGenerationMode("notes")}
              className={`flex-1 px-4 py-3 rounded border text-sm font-medium transition-colors ${
                generationMode === "notes"
                  ? "bg-black text-white border-black"
                  : "bg-white text-gray-700 border-gray-300 hover:border-gray-400"
              }`}
            >
              Project Briefing
            </button>
          </div>
        </div>
      )}

      {isMinimalCapture ? null : (
      <div>
        <label className="text-sm font-medium">Title <span className="text-red-500">*</span></label>
        <input 
          name="title" 
          placeholder="Android launch push" 
          className="w-full border rounded p-2" 
          required 
          minLength={3}
          maxLength={120}
        />
      </div>
      )}

      {/* AI checkpoint count selector */}
      {!isMinimalCapture && generationMode === "flashcards" && (
        <div>
          <label className="text-sm font-medium">AI checkpoints</label>
          <select
            className="mt-1 w-full border rounded p-2 bg-white"
            value={cardCount}
            onChange={(e) => setCardCount(Number(e.target.value))}
          >
            <option value={10}>10 checkpoints</option>
            <option value={15}>15 checkpoints</option>
            <option value={20}>20 checkpoints (recommended)</option>
            <option value={30}>30 checkpoints</option>
            <option value={50}>50 checkpoints</option>
            <option value={75}>75 checkpoints</option>
            <option value={100}>100 checkpoints (slower)</option>
          </select>
        </div>
      )}

      {isMinimalCapture ? (
        <div className="flex items-start gap-3">
          <LogoMark busy={pending} />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-950">{slides ? "New capture presentation" : "New capture briefing"}</h2>
            <p role="status" className={`mt-0.5 text-sm ${pending ? "ai-shimmer w-fit" : "text-slate-600"}`}>
              {pending
                ? slides ? "Mate-E is building your slides…" : "Mate-E is writing it, with research and a fact check. This can take a minute or two…"
                : slides ? "Paste notes, write, or upload a document, spreadsheet or picture. Mate-E builds slides you can edit and download as PowerPoint, with charts where your numbers call for them." : "Paste notes, write, or upload a file, including spreadsheets, and say what you need: a script, an email, a report, social posts or a briefing. Mate-E writes it from your material, with charts where your numbers call for them."}
            </p>
          </div>
        </div>
      ) : null}

      {isMinimalCapture ? (
        <div
          className="space-y-4"
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            setDropping(true);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
          }}
          onDrop={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            setDropping(false);
            attachDropped(event.dataTransfer.files);
          }}
        >
          <div className={`ai-composer ${pending ? "ai-composer-busy" : ""}`} style={{ borderRadius: "1.5rem" }}>
            <textarea
              ref={writeRef}
              name="writeContent"
              rows={12}
              value={captureContent}
              onChange={(e) => setCaptureContent(e.target.value)}
              placeholder={dropping ? "Let go to attach your file" : slides ? "What should the presentation cover? Paste your notes, and say who it's for or how many slides if you like." : "What do you need? E.g. \"a 60-second video script from these notes\". Write, paste, or drop a file here."}
              className={`block min-h-[280px] w-full rounded-[1.4rem] bg-white px-4 py-4 text-base text-slate-900 outline-none ${dropping ? "ai-drop" : ""}`}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={uploadRef}
              id="upload-input"
              type="file"
              name="upload"
              accept={slides ? ".pptx,.pdf,.docx,.csv,.tsv,.xlsx,.json,.srt,.vtt,image/png,image/jpeg,image/webp,image/gif" : ".pptx,.pdf,.csv,.tsv,.xlsx,.json,.srt,.vtt,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/vtt,video/*,audio/*,image/png,image/jpeg,image/webp,image/gif"}
              className="hidden"
              onChange={(e) => {
                const f = e.currentTarget.files?.[0];
                setUploadName(f ? f.name : "");
                setUploadKind(classifyUploadKind(f));
              }}
            />
            <button
              type="button"
              className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
              onClick={() => uploadRef.current?.click()}
            >
              Attach file
            </button>
            {uploadName ? (
              <span className="inline-flex max-w-full items-center rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-700" title={uploadName}>
                {uploadName}
              </span>
            ) : null}
            {captureContent || uploadName ? (
              <button
                type="button"
                className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                onClick={() => {
                  setCaptureContent("");
                  if (uploadRef.current) uploadRef.current.value = "";
                  setUploadName("");
                  setUploadKind("pdf");
                }}
              >
                Clear
              </button>
            ) : null}
          </div>
        </div>
      ) : (
      <>
      <div>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {([
            ["upload", "Upload"],
            ["paste", "Paste"],
            ["write", "Write"],
          ] as const).map(([value, label]) => {
            const active = intakeMode === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => setIntakeMode(value)}
                className={active
                  ? "rounded-2xl border border-slate-950 bg-slate-950 px-4 py-3 text-left text-white"
                  : "rounded-2xl border border-slate-300 bg-white px-4 py-3 text-left text-slate-900 hover:bg-slate-50"
                }
              >
                <div className="text-sm font-medium">{label}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className={intakeMode === "paste" ? "" : "hidden"}>
        <div className="space-y-2">
          <textarea
            ref={pasteRef}
            name="pasteContent"
            rows={6}
            value={pasteContent}
            onChange={(e) => setPasteContent(e.target.value)}
            placeholder="Paste"
            className="w-full border rounded p-2"
          />
          <div className="flex gap-2">
            <button
              type="button"
              className="px-3 border rounded"
              onClick={async () => {
                try {
                  const clip = await navigator.clipboard.readText();
                  if (clip) setPasteContent(clip);
                  else toast.message("Clipboard is empty");
                } catch {
                  toast.error("Couldn't read clipboard");
                }
              }}
            >
              Paste
            </button>
            <button
              type="button"
              className="px-3 border rounded"
              onClick={() => setPasteContent("")}
            >
              Clear
            </button>
          </div>
        </div>
      </div>

      <div className={intakeMode === "write" ? "" : "hidden"}>
        <div className="space-y-2">
          <textarea
            ref={writeRef}
            name="writeContent"
            rows={8}
            value={writtenContent}
            onChange={(e) => setWrittenContent(e.target.value)}
            placeholder="Write"
            className="w-full border rounded p-2"
          />
          <div className="flex gap-2">
            <button
              type="button"
              className="px-3 border rounded"
              onClick={() => setWrittenContent("")}
            >
              Clear
            </button>
          </div>
        </div>
      </div>

      <div className={intakeMode === "upload" ? "" : "hidden"}>
        <div className="flex items-center gap-2">
          <input
            ref={uploadRef}
            id="upload-input"
            type="file"
            name="upload"
            accept=".pptx,.pdf,.csv,.tsv,.xlsx,.json,.srt,.vtt,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/vtt,video/*,audio/*,image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const f = e.currentTarget.files?.[0];
              setUploadName(f ? f.name : "");
              setUploadKind(classifyUploadKind(f));
            }}
          />
          <button
            type="button"
            className="px-3 py-2 border rounded bg-white"
            onClick={() => uploadRef.current?.click()}
          >
            Choose file
          </button>
          <span
            className="max-w-[50%] inline-flex items-center px-3 py-1 rounded-full border bg-gray-50 text-gray-700 text-xs truncate"
            title={uploadName || "No file chosen"}
            aria-live="polite"
          >
            {uploadName || "No file chosen"}
          </span>
          <button
            type="button"
            className="px-3 py-2 border rounded"
            onClick={() => {
              if (uploadRef.current) uploadRef.current.value = "";
              setUploadName("");
              setUploadKind("pdf");
            }}
          >
            Clear
          </button>
        </div>
        <div className="mt-2 text-xs text-slate-500">{describeUploadKind(uploadKind)}</div>
      </div>
        </>
      )}

      <button className="rounded-full bg-slate-950 px-5 py-2.5 text-sm font-medium text-white disabled:opacity-60" type="submit" disabled={pending}>
        {pending 
          ? "Preparing..." 
          : isMinimalCapture
            ? slides ? "Build presentation" : "Save capture briefing"
            : generationMode === "flashcards" 
            ? "Build AI checkpoints" 
            : "Build capture briefing"}
      </button>
    </form>
  );
}

const NO_MEDIA = "Presentations can't be built from audio or video yet. Try a document, slides, picture or captions file.";

/** A picture PowerPoint can show, with its size: WebP becomes PNG and very large ones are scaled down. */
async function prepareSlideImage(file: File) {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return null;
  const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && /^image\/(png|jpeg|gif)$/.test(file.type)) return { file, width: bitmap.width, height: bitmap.height };
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const type = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
  if (!blob) return null;
  const name = `${file.name.replace(/\.[^.]+$/, "") || "image"}.${type === "image/jpeg" ? "jpg" : "png"}`;
  return { file: new File([blob], name, { type }), width: canvas.width, height: canvas.height };
}

function buildProjectTitle(content: string, uploadName: string, currentProjectName?: string) {
  const firstLine = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);

  if (firstLine) {
    return firstLine.slice(0, 120);
  }

  if (uploadName.trim()) {
    return `Project: ${uploadName.trim()}`.slice(0, 120);
  }

  if (currentProjectName?.trim()) {
    return currentProjectName.trim().slice(0, 120);
  }

  return "New project";
}

function looksLikeUrlInput(value: string) {
  const trimmed = value.trim();
  return /^https?:\/\//i.test(trimmed) || /^www\./i.test(trimmed);
}

function classifyUploadKind(file: File | undefined) {
  if (!file) return "pdf" as const;
  const type = (file.type || "").toLowerCase();
  const name = (file.name || "").toLowerCase();

  if (type.startsWith("video/") || type.startsWith("audio/") || /\.(mp4|mov|m4v|webm|mp3|m4a|wav|ogg)$/i.test(name)) {
    return "video" as const;
  }

  if (type.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(name)) {
    return "image" as const;
  }

  if (/\.(srt|vtt)$/i.test(name) || type.includes("vtt")) {
    return "subtitle" as const;
  }

  return "pdf" as const;
}

function describeUploadKind(kind: UploadKind) {
  if (kind === "subtitle") return "subtitle file";
  if (kind === "video") return "audio or video";
  if (kind === "image") return "image";
  return "document or slides";
}
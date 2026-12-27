"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ObjectBody, objectBox, objectTextStyle, pct } from "@/components/SlideObjects";
import SlideView from "@/components/SlideView";
import { SLIDE_H, SLIDE_W, type DeckStyle, type Slide, type SlideObject, type ThemeId } from "@/lib/presentationContent";

type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const HANDLE_SPOT: Record<Handle, { left: string; top: string; cursor: string }> = {
  nw: { left: "0%", top: "0%", cursor: "nwse-resize" }, n: { left: "50%", top: "0%", cursor: "ns-resize" }, ne: { left: "100%", top: "0%", cursor: "nesw-resize" }, e: { left: "100%", top: "50%", cursor: "ew-resize" },
  se: { left: "100%", top: "100%", cursor: "nwse-resize" }, s: { left: "50%", top: "100%", cursor: "ns-resize" }, sw: { left: "0%", top: "100%", cursor: "nesw-resize" }, w: { left: "0%", top: "50%", cursor: "ew-resize" },
};
const SNAP = 0.08;
const round2 = (value: number) => Math.round(value * 100) / 100;

type Drag =
  | { mode: "move"; startX: number; startY: number; origin: SlideObject[]; moved: boolean }
  | { mode: "resize"; handle: Handle; startX: number; startY: number; origin: SlideObject; keep: boolean }
  | { mode: "rotate"; origin: SlideObject; centerX: number; centerY: number };

/** An object moved by (dx, dy) inches, snapped to the slide's edges and centre and to the other objects. */
function snapMove(origin: SlideObject[], others: SlideObject[], dx: number, dy: number) {
  const left = Math.min(...origin.map((item) => item.x)) + dx;
  const top = Math.min(...origin.map((item) => item.y)) + dy;
  const right = Math.max(...origin.map((item) => item.x + item.w)) + dx;
  const bottom = Math.max(...origin.map((item) => item.y + item.h)) + dy;
  const xs = [0, SLIDE_W / 2, SLIDE_W, ...others.flatMap((item) => [item.x, item.x + item.w / 2, item.x + item.w])];
  const ys = [0, SLIDE_H / 2, SLIDE_H, ...others.flatMap((item) => [item.y, item.y + item.h / 2, item.y + item.h])];
  const best = (edges: number[], lines: number[]) => {
    let found: { shift: number; line: number } | null = null;
    for (const edge of edges) for (const line of lines) {
      const shift = line - edge;
      if (Math.abs(shift) <= SNAP && (!found || Math.abs(shift) < Math.abs(found.shift))) found = { shift, line };
    }
    return found;
  };
  const sx = best([left, (left + right) / 2, right], xs);
  const sy = best([top, (top + bottom) / 2, bottom], ys);
  return { dx: dx + (sx?.shift ?? 0), dy: dy + (sy?.shift ?? 0), guides: { x: sx?.line, y: sy?.line } };
}

/** An object resized from one handle, in its own (turned) frame, the opposite side staying put. */
export function resizeObject(item: SlideObject, handle: Handle, dx: number, dy: number, keepShape: boolean): SlideObject {
  const angle = (item.rotate * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // The pointer's move, in the object's own frame.
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;
  const east = handle.includes("e") ? 1 : handle.includes("w") ? -1 : 0;
  const south = handle.includes("s") ? 1 : handle.startsWith("n") ? -1 : 0;
  const line = item.kind === "shape" && item.shape === "line";
  let w = Math.max(line ? 0.05 : 0.1, item.w + east * lx);
  let h = line ? item.h : Math.max(0.1, item.h + south * ly);
  if (keepShape && east && south && item.w > 0 && item.h > 0) {
    const scale = Math.max(w / item.w, h / item.h);
    w = Math.max(0.1, item.w * scale);
    h = Math.max(0.1, item.h * scale);
  }
  // The centre moves by half the growth, toward the dragged side, turned back onto the slide.
  const shiftX = (east * (w - item.w)) / 2;
  const shiftY = (south * (h - item.h)) / 2;
  const cx = item.x + item.w / 2 + shiftX * cos - shiftY * sin;
  const cy = item.y + item.h / 2 + shiftX * sin + shiftY * cos;
  return { ...item, w: round2(w), h: round2(h), x: round2(cx - w / 2), y: round2(cy - h / 2) };
}

/**
 * The slide being edited, as in PowerPoint: its own text typed into where it stands, and the
 * user's text boxes, shapes and pictures over it, which are selected with a click (Shift adds),
 * dragged, resized from their handles, turned from the round handle above, and typed into after a
 * double-click. Every finished move or edit is handed back once (`onObjects`), for undo.
 */
export default function SlideCanvas({ slide, theme, index, selected, onSelect, onObjects, editingId, onEditing, onEdit, onPicture, onFocusField, onContextMenu, readOnly = false }: {
  slide: Slide;
  theme: ThemeId | DeckStyle;
  index: number;
  selected: string[];
  onSelect: (ids: string[]) => void;
  onObjects: (objects: SlideObject[]) => void;
  editingId: string | null;
  onEditing: (id: string | null) => void;
  onEdit?: (field: string, value: string) => void;
  onPicture?: () => void;
  onFocusField?: (group: "title" | "body") => void;
  onContextMenu?: (event: { x: number; y: number; onObject: boolean }) => void;
  readOnly?: boolean;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [live, setLiveState] = useState<SlideObject[] | null>(null);
  const liveRef = useRef<SlideObject[] | null>(null);
  const setLive = (value: SlideObject[] | null) => { liveRef.current = value; setLiveState(value); };
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({});
  const drag = useRef<Drag | null>(null);
  const objects = live ?? slide.objects ?? [];
  const chosen = new Set(selected);

  // A drag left half-way (the slide changed under it) is dropped.
  useEffect(() => { liveRef.current = null; setLiveState(null); drag.current = null; }, [slide]);

  const inchesPerPixel = () => SLIDE_W / (stageRef.current?.getBoundingClientRect().width || 1);

  function begin(event: ReactPointerEvent, next: Drag) {
    drag.current = next;
    const onMove = (move: PointerEvent) => {
      const current = drag.current;
      if (!current) return;
      const base = slide.objects ?? [];
      if (current.mode === "move") {
        const px = move.clientX - current.startX;
        const py = move.clientY - current.startY;
        if (!current.moved && Math.hypot(px, py) < 3) return;
        current.moved = true;
        const ids = new Set(current.origin.map((item) => item.id));
        const snapped = move.altKey ? { dx: px * inchesPerPixel(), dy: py * inchesPerPixel(), guides: {} } : snapMove(current.origin, base.filter((item) => !ids.has(item.id)), px * inchesPerPixel(), py * inchesPerPixel());
        setGuides(snapped.guides);
        setLive(base.map((item) => {
          const from = current.origin.find((origin) => origin.id === item.id);
          return from ? { ...item, x: round2(from.x + snapped.dx), y: round2(from.y + snapped.dy) } : item;
        }));
      } else if (current.mode === "resize") {
        const resized = resizeObject(current.origin, current.handle, (move.clientX - current.startX) * inchesPerPixel(), (move.clientY - current.startY) * inchesPerPixel(), current.keep || move.shiftKey);
        setLive(base.map((item) => (item.id === resized.id ? resized : item)));
      } else {
        let angle = (Math.atan2(move.clientY - current.centerY, move.clientX - current.centerX) * 180) / Math.PI + 90;
        angle = ((angle % 360) + 360) % 360;
        if (move.shiftKey) angle = Math.round(angle / 15) * 15;
        else for (const right of [0, 90, 180, 270, 360]) if (Math.abs(angle - right) < 4) angle = right;
        setLive(base.map((item) => (item.id === current.origin.id ? { ...item, rotate: Math.round(angle) % 360 } : item)));
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const current = drag.current;
      drag.current = null;
      setGuides({});
      const value = liveRef.current;
      setLive(null);
      if (value && !(current?.mode === "move" && !current.moved)) onObjects(value);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    event.preventDefault();
  }

  function pressObject(event: ReactPointerEvent, item: SlideObject) {
    if (readOnly || editingId === item.id || event.button !== 0) return;
    event.stopPropagation();
    let next = selected;
    if (event.shiftKey || event.ctrlKey || event.metaKey) next = chosen.has(item.id) ? selected.filter((id) => id !== item.id) : [...selected, item.id];
    else if (!chosen.has(item.id)) next = [item.id];
    if (next !== selected) onSelect(next);
    if (editingId) onEditing(null);
    const moving = (slide.objects ?? []).filter((entry) => next.includes(entry.id));
    if (moving.length) begin(event, { mode: "move", startX: event.clientX, startY: event.clientY, origin: moving, moved: false });
  }

  const single = selected.length === 1 ? objects.find((item) => item.id === selected[0]) : undefined;

  return (
    <div
      className="relative select-none"
      onPointerDown={(event) => {
        const target = event.target as HTMLElement;
        if (!target.closest("[data-object]") && !target.closest("[data-handle]") && selected.length) onSelect([]);
      }}
      onContextMenu={(event) => {
        if (!onContextMenu || readOnly) return;
        const target = event.target as HTMLElement;
        if (target.closest("[contenteditable=true]")) return;
        event.preventDefault();
        onContextMenu({ x: event.clientX, y: event.clientY, onObject: Boolean(target.closest("[data-object]")) });
      }}
    >
      <SlideView slide={slide} theme={theme} index={index} objects={false} onEdit={readOnly ? undefined : onEdit} onPicture={readOnly ? undefined : onPicture} onFocusField={onFocusField} />
      {/* The user's objects, over the slide; this layer lets clicks through except on them. */}
      <div ref={stageRef} className="pointer-events-none absolute inset-0" style={{ containerType: "inline-size" }}>
        {objects.map((item) => {
          const isLine = item.kind === "shape" && item.shape === "line";
          const editing = editingId === item.id;
          return (
            <div
              key={item.id}
              data-object={item.id}
              role="button"
              aria-label={`${item.kind === "image" ? "Picture" : item.kind === "text" ? "Text box" : "Shape"}${item.text ? `: ${item.text.slice(0, 40)}` : ""}`}
              aria-pressed={chosen.has(item.id)}
              className={`pointer-events-auto ${readOnly ? "" : editing ? "cursor-text" : "cursor-move"}`}
              style={objectBox(item)}
              onPointerDown={(event) => pressObject(event, item)}
              onDoubleClick={() => { if (!readOnly && item.kind !== "image") { onSelect([item.id]); onEditing(item.id); } }}
            >
              {/* A thin line gets a wider place to grab. */}
              {isLine ? <div className="absolute inset-x-0 -inset-y-2" /> : null}
              <ObjectBody item={item} hideText={editing} />
              {editing ? <ObjectTextEditor item={item} onDone={(text) => {
                onEditing(null);
                const rest = (slide.objects ?? []);
                if (item.kind === "text" && !text.trim()) onObjects(rest.filter((entry) => entry.id !== item.id));
                else if (text !== item.text) onObjects(rest.map((entry) => (entry.id === item.id ? { ...entry, text } : entry)));
              }} /> : null}
              {chosen.has(item.id) && !readOnly ? (
                <>
                  <div className={`pointer-events-none absolute ${isLine ? "-inset-y-1 inset-x-0" : "inset-0"} outline outline-2 outline-offset-1 outline-sky-500 ${editing ? "outline-dashed" : ""}`} />
                  {single?.id === item.id && !editing ? (
                    <>
                      {(isLine ? (["w", "e"] as Handle[]) : HANDLES).map((handle) => (
                        <span
                          key={handle}
                          data-handle={handle}
                          aria-hidden="true"
                          onPointerDown={(event) => { event.stopPropagation(); begin(event, { mode: "resize", handle, startX: event.clientX, startY: event.clientY, origin: item, keep: item.kind === "image" && handle.length === 2 }); }}
                          className="absolute z-10 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-sky-600 bg-white shadow"
                          style={{ left: HANDLE_SPOT[handle].left, top: HANDLE_SPOT[handle].top, cursor: HANDLE_SPOT[handle].cursor }}
                        />
                      ))}
                      <span
                        data-handle="rotate"
                        aria-hidden="true"
                        title="Turn (Shift: in 15° steps)"
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          const box = (event.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
                          begin(event, { mode: "rotate", origin: item, centerX: box.left + box.width / 2, centerY: box.top + box.height / 2 });
                        }}
                        className="absolute left-1/2 z-10 h-3 w-3 -translate-x-1/2 cursor-grab rounded-full border border-sky-600 bg-white shadow"
                        style={{ top: "-22px" }}
                      />
                    </>
                  ) : null}
                </>
              ) : null}
            </div>
          );
        })}
        {guides.x !== undefined ? <div className="absolute inset-y-0 w-px bg-rose-500/80" style={{ left: pct(guides.x, SLIDE_W) }} /> : null}
        {guides.y !== undefined ? <div className="absolute inset-x-0 h-px bg-rose-500/80" style={{ top: pct(guides.y, SLIDE_H) }} /> : null}
      </div>
    </div>
  );
}

/** Typing into a text box or shape: its text, as it will look, handed back when you leave it. */
function ObjectTextEditor({ item, onDone }: { item: SlideObject; onDone: (text: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.focus();
    // The cursor goes to the end of the text, as when you click into a box.
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, []);
  return (
    <div
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline
      aria-label="Text"
      data-object-editor
      spellCheck
      className="absolute inset-0 cursor-text outline-none"
      style={{ ...objectTextStyle(item), whiteSpace: "pre-wrap" }}
      onPointerDown={(event) => event.stopPropagation()}
      onBlur={(event) => onDone((event.currentTarget.innerText ?? "").replace(/\u00a0/g, " ").replace(/\n$/, ""))}
      onKeyDown={(event) => {
        // Bold, italic and underline go on to the page's shortcuts; other keys are for typing.
        if (!((event.ctrlKey || event.metaKey) && ["b", "i", "u"].includes(event.key.toLowerCase()))) event.stopPropagation();
        if (event.key === "Escape") event.currentTarget.blur();
      }}
      onPaste={(event) => {
        event.preventDefault();
        document.execCommand("insertText", false, event.clipboardData.getData("text/plain"));
      }}
    >
      {item.text}
    </div>
  );
}

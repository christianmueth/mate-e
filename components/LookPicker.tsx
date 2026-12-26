"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import SlideView from "@/components/SlideView";
import { CANVASES, FONTS, FRAMES, MOTIFS, normalizeStyle, remixLook, type DeckStyle, type FontId, type Presentation } from "@/lib/presentationContent";
import { searchGallery, THEME_FAMILIES } from "@/lib/themeLibrary";

const chip = "rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40";
const field = "w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900";
const PAGE = 30;
const FILTERS = ["All", "Classic", ...THEME_FAMILIES, "Dark"] as const;
type Filter = (typeof FILTERS)[number];

const FRAME_LABELS: Record<(typeof FRAMES)[number], string> = { classic: "Classic", centered: "Centered", sidebar: "Sidebar", band: "Title band", magazine: "Magazine", split: "Split" };

/**
 * Every look a deck can take, each shown on the deck's own first slide: the one made for it, a
 * gallery of about 150 (searchable by name, family or color), looks copied from any website or
 * designed from a few words, remixes, and the current look's colors and type to adjust by hand.
 */
export default function LookPicker({ presentation, subject, current, disabled, onPick }: {
  presentation: Presentation;
  subject: string;
  current: DeckStyle;
  disabled: boolean;
  onPick: (look: DeckStyle) => void;
}) {
  const [filter, setFilter] = useState<Filter>("All");
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [ideas, setIdeas] = useState<DeckStyle[]>(() => Array.from({ length: 4 }, () => remixLook()));
  const [made, setMade] = useState<DeckStyle[]>([]);
  const [site, setSite] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState<"site" | "describe" | null>(null);
  const [custom, setCustom] = useState<DeckStyle | null>(null);
  const first = presentation.slides[0];
  // The look Mate-E designed (kept when another is picked), and a picked look of its own.
  const designed = presentation.designed;
  const picked = presentation.theme === "custom" ? presentation.style : undefined;
  const looks = useMemo(() => searchGallery(query, filter), [query, filter]);
  const same = (a?: DeckStyle | null, b?: DeckStyle | null) => Boolean(a && b && a.label === b.label && a.accent === b.accent && a.bg === b.bg && a.frame === b.frame && a.motif === b.motif);

  async function make(kind: "site" | "describe") {
    const value = (kind === "site" ? site : description).trim();
    if (!value || busy) return;
    setBusy(kind);
    try {
      const response = await fetch("/api/presentations/look", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(kind === "site" ? { url: value } : { description: value, subject }) });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; style?: DeckStyle; error?: string } | null;
      const style = data?.ok ? normalizeStyle(data.style) : null;
      if (!style) throw new Error(data?.error || "Couldn't make that look.");
      setMade((items) => [style, ...items].slice(0, 6));
      onPick(style);
      toast.success(`Applied "${style.label}".`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't make that look.");
    } finally {
      setBusy(null);
    }
  }

  const tile = (key: string, label: string, style: DeckStyle) => (
    <button
      key={key}
      type="button"
      role="radio"
      aria-checked={same(style, current)}
      disabled={disabled}
      onClick={() => onPick(style)}
      className={`group min-w-0 rounded-lg p-1 text-left disabled:opacity-60 ${same(style, current) ? "bg-slate-950 text-white" : "hover:bg-slate-100"}`}
    >
      <div className="pointer-events-none overflow-hidden rounded-md border border-slate-200">
        <SlideView slide={first} theme={style} index={0} thumbnail />
      </div>
      <span className="mt-1 block truncate px-0.5 text-[11px] font-medium">{label}</span>
    </button>
  );
  if (!first) return null;
  const edit = custom ?? current;
  const setEdit = (patch: Partial<DeckStyle>) => setCustom({ ...edit, ...patch, label: edit.label.endsWith("(custom)") ? edit.label : `${edit.label} (custom)`.slice(0, 40) });

  return (
    <div className="mt-4 space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div className="grid gap-3 md:grid-cols-2">
        <form onSubmit={(event) => { event.preventDefault(); void make("site"); }} className="grid gap-1">
          <label htmlFor="look-site" className="text-xs font-semibold text-slate-700">Copy a website&apos;s look</label>
          <div className="flex gap-2">
            <input id="look-site" value={site} onChange={(event) => setSite(event.target.value)} placeholder="yourcompany.com" inputMode="url" className={field} />
            <button type="submit" disabled={!site.trim() || Boolean(busy) || disabled} className="shrink-0 rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">{busy === "site" ? "Reading…" : "Use"}</button>
          </div>
          <p className="text-[11px] text-slate-500">Takes its colors and the nearest fonts.</p>
        </form>
        <form onSubmit={(event) => { event.preventDefault(); void make("describe"); }} className="grid gap-1">
          <label htmlFor="look-describe" className="text-xs font-semibold text-slate-700">Describe a look</label>
          <div className="flex gap-2">
            <input id="look-describe" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="1980s arcade, Swiss poster, calm spa…" maxLength={300} className={field} />
            <button type="submit" disabled={!description.trim() || Boolean(busy) || disabled} className="shrink-0 rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">{busy === "describe" ? "Designing…" : "Design"}</button>
          </div>
          <p className="text-[11px] text-slate-500">Mate-E designs colors, type, layout and pattern for it.</p>
        </form>
      </div>

      {made.length || designed || picked ? (
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-600">Made for you</p>
          <div role="radiogroup" aria-label="Looks made for this deck" className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {designed ? tile("designed", `${designed.label} (made for this deck)`, designed) : null}
            {picked && !same(picked, designed) && !made.some((style) => same(style, picked)) ? tile("picked", `${picked.label} (current)`, picked) : null}
            {made.map((style, at) => tile(`made-${at}`, style.label, style))}
          </div>
        </div>
      ) : null}

      <div>
        <div className="flex flex-wrap items-center gap-2">
          <input value={query} onChange={(event) => { setQuery(event.target.value); setShown(PAGE); }} placeholder="Search looks: green, night, retro…" aria-label="Search looks" className={`${field} max-w-[16rem] py-1.5`} />
          <div role="tablist" aria-label="Families" className="flex flex-wrap gap-1">
            {FILTERS.map((name) => (
              <button key={name} type="button" role="tab" aria-selected={filter === name} onClick={() => { setFilter(name); setShown(PAGE); }} className={`rounded-full px-2.5 py-1 text-xs font-medium ${filter === name ? "bg-slate-950 text-white" : "text-slate-700 hover:bg-slate-200"}`}>
                {name}
              </button>
            ))}
          </div>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">{looks.length} look{looks.length === 1 ? "" : "s"}</p>
        <div role="radiogroup" aria-label="Slide looks" className="mt-1 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {looks.slice(0, shown).map((look) => tile(look.id, look.style.label, look.style))}
        </div>
        {looks.length > shown ? <button type="button" onClick={() => setShown((value) => value + PAGE)} className={`${chip} mt-2`}>Show more ({looks.length - shown})</button> : null}
        {!looks.length ? <p className="mt-2 text-sm text-slate-600">No look matches that. Try a color or a mood, or describe it above.</p> : null}
      </div>

      <div>
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600">Remix ideas</p>
          <button type="button" onClick={() => setIdeas(Array.from({ length: 4 }, () => remixLook()))} className={chip}>Shuffle</button>
        </div>
        <div role="radiogroup" aria-label="Remixed looks" className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ideas.map((style, at) => tile(`idea-${at}`, style.label, style))}
        </div>
      </div>

      <details className="rounded-lg border border-slate-200 bg-white p-3" onToggle={(event) => { if ((event.target as HTMLDetailsElement).open) setCustom(null); }}>
        <summary className="cursor-pointer text-xs font-semibold uppercase tracking-[0.14em] text-slate-600">Adjust this look by hand</summary>
        <div className="mt-3 grid gap-3 md:grid-cols-[minmax(0,1fr)_14rem]">
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {([["accent", "Accent"], ["accent2", "Second accent"], ["bg", "Background"], ["dark", "Title slides"]] as const).map(([key, name]) => (
                <label key={key} className="grid gap-1 text-xs font-medium text-slate-700">
                  {name}
                  <input type="color" value={`#${edit[key]}`} onChange={(event) => setEdit({ [key]: event.target.value.slice(1).toUpperCase() } as Partial<DeckStyle>)} className="h-9 w-full cursor-pointer rounded-lg border border-slate-300 bg-white p-1" />
                </label>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {([["headingFont", "Heading font"], ["font", "Text font"]] as const).map(([key, name]) => (
                <label key={key} className="grid gap-1 text-xs font-medium text-slate-700">
                  {name}
                  <select value={edit[key]} onChange={(event) => setEdit({ [key]: event.target.value as FontId } as Partial<DeckStyle>)} className={field}>
                    {(Object.keys(FONTS) as FontId[]).map((id) => <option key={id} value={id}>{FONTS[id].label}</option>)}
                  </select>
                </label>
              ))}
              <label className="grid gap-1 text-xs font-medium text-slate-700">
                Arrangement
                <select value={edit.frame} onChange={(event) => setEdit({ frame: event.target.value as DeckStyle["frame"] })} className={field}>
                  {FRAMES.map((id) => <option key={id} value={id}>{FRAME_LABELS[id]}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-xs font-medium text-slate-700">
                Pattern
                <select value={edit.motif} onChange={(event) => setEdit({ motif: event.target.value as DeckStyle["motif"] })} className={field}>
                  {MOTIFS.map((id) => <option key={id} value={id}>{id === "none" ? "None" : `${id[0].toUpperCase()}${id.slice(1)}`}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-xs font-medium text-slate-700">
                Slides
                <select value={edit.canvas} onChange={(event) => setEdit({ canvas: event.target.value as DeckStyle["canvas"] })} className={field}>
                  {CANVASES.map((id) => <option key={id} value={id}>{id === "light" ? "Light" : id === "dark" ? "Dark" : "Light and dark"}</option>)}
                </select>
              </label>
              <div className="grid content-end gap-1.5 text-xs font-medium text-slate-700">
                <label className="flex items-center gap-2"><input type="checkbox" checked={edit.upper} onChange={(event) => setEdit({ upper: event.target.checked })} />Capital headings</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={edit.corners === "round"} onChange={(event) => setEdit({ corners: event.target.checked ? "round" : "square" })} />Round corners</label>
              </div>
            </div>
          </div>
          <div className="grid content-start gap-2">
            <div className="pointer-events-none overflow-hidden rounded-md border border-slate-200">
              <SlideView slide={presentation.slides[1] ?? first} theme={normalizeStyle(edit) ?? edit} index={1} thumbnail />
            </div>
            <button
              type="button"
              disabled={disabled || !custom}
              onClick={() => {
                const style = custom ? normalizeStyle(custom) : null;
                if (style) onPick(style);
              }}
              className="rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Apply these changes
            </button>
            <p className="text-[11px] text-slate-500">Colors are adjusted where needed so text stays easy to read.</p>
          </div>
        </div>
      </details>
    </div>
  );
}

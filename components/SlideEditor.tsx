"use client";

import { useState } from "react";
import { chartNumber, MAX_CHART_LABELS, MAX_CHART_SERIES, type ChartSpec, type ChartType } from "@/lib/charts";
import { changeLayout, SLIDE_LAYOUTS, type Slide, type SlideLayout } from "@/lib/presentationContent";

const field = "w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-slate-900";
const label = "grid min-w-0 gap-1 text-xs font-medium text-slate-700";
const small = "rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50";

/** Lines are kept as typed (a blank last line is a new bullet being started) and tidied on save. */
function Lines({ name, value, onChange }: { name: string; value: string[]; onChange: (next: string[]) => void }) {
  return (
    <label className={label}>
      {name}
      <textarea value={value.join("\n")} onChange={(event) => onChange(event.target.value ? event.target.value.split("\n") : [])} rows={Math.min(8, Math.max(3, value.length + 1))} className={field} />
    </label>
  );
}

function Pairs({ name, keys, value, max, onChange }: { name: string; keys: [string, string]; value: Array<[string, string]>; max: number; onChange: (next: Array<[string, string]>) => void }) {
  const set = (at: number, side: 0 | 1, text: string) => onChange(value.map((pair, index) => (index === at ? (side === 0 ? [text, pair[1]] : [pair[0], text]) : pair)));
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-xs font-medium text-slate-700">{name}</legend>
      {value.map((pair, at) => (
        <div key={at} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-2">
          <input value={pair[0]} onChange={(event) => set(at, 0, event.target.value)} placeholder={keys[0]} aria-label={`${keys[0]} ${at + 1}`} className={field} />
          <input value={pair[1]} onChange={(event) => set(at, 1, event.target.value)} placeholder={keys[1]} aria-label={`${keys[1]} ${at + 1}`} className={field} />
          <button type="button" onClick={() => onChange(value.filter((_, index) => index !== at))} aria-label={`Remove ${at + 1}`} className="rounded-full px-2 py-1 text-xs font-medium text-slate-500 hover:text-rose-700">Remove</button>
        </div>
      ))}
      {value.length < max ? <button type="button" onClick={() => onChange([...value, ["", ""]])} className={`${small} w-fit`}>+ Add</button> : null}
    </fieldset>
  );
}

/** A chart's numbers as rows: "label, value, value". */
function chartRows(chart: ChartSpec | null) {
  if (!chart) return "";
  return chart.labels.map((label, at) => [label, ...chart.series.map((entry) => (entry.values[at] ?? "").toString())].join(", ")).join("\n");
}

/** Chart fields. The rows are kept as typed and read on every change; the deck tidies them on save. */
function ChartFields({ chart, title, onChange }: { chart: ChartSpec | null; title: string; onChange: (next: ChartSpec) => void }) {
  const current: ChartSpec = chart ?? { type: "bar", title: "", unit: "", labels: [], series: [{ name: "", values: [] }], source: "" };
  const [names, setNames] = useState(current.series.map((entry) => entry.name).join(", "));
  const [rows, setRows] = useState(chartRows(chart));
  const read = (namesText: string, rowsText: string): Pick<ChartSpec, "labels" | "series"> => {
    const seriesNames = namesText.split(",").map((item) => item.trim()).slice(0, MAX_CHART_SERIES);
    const count = Math.max(1, seriesNames.filter(Boolean).length);
    const parsed = rowsText.split("\n").map((row) => row.split(",").map((cell) => cell.trim())).filter((cells) => cells.some(Boolean)).slice(0, MAX_CHART_LABELS)
      // The last cells are the values; anything before them is the label, commas and all.
      .map((cells) => ({ label: cells.slice(0, Math.max(1, cells.length - count)).join(", "), values: cells.slice(Math.max(1, cells.length - count)).map(chartNumber) }));
    return {
      labels: parsed.map((row) => row.label),
      series: Array.from({ length: count }, (_, at) => ({ name: seriesNames[at] || (at ? `Series ${at + 1}` : title), values: parsed.map((row) => row.values[at] ?? null) })),
    };
  };
  const set = (patch: Partial<ChartSpec>) => onChange({ ...current, ...patch });
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
        <label className={label}>
          Chart type
          <select value={current.type} onChange={(event) => set({ type: event.target.value as ChartType })} className={field}>
            <option value="bar">Bars: compare amounts</option>
            <option value="line">Line: change over time</option>
            <option value="pie">Pie: parts of a whole</option>
          </select>
        </label>
        <label className={label}>
          Chart title (optional)
          <input value={current.title} onChange={(event) => set({ title: event.target.value })} maxLength={140} className={field} />
        </label>
      </div>
      <label className={label}>
        What is measured (one name per series, separated by commas)
        <input value={names} onChange={(event) => { setNames(event.target.value); set(read(event.target.value, rows)); }} placeholder="Revenue, Costs" className={field} />
      </label>
      <label className={label}>
        Numbers, one row per item: label, then a value for each series
        <textarea value={rows} onChange={(event) => { setRows(event.target.value); set(read(names, event.target.value)); }} rows={Math.min(10, Math.max(4, rows.split("\n").length + 1))} placeholder={"Q1, 120, 80\nQ2, 150, 95"} className={`${field} font-mono`} />
      </label>
      <div className="grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
        <label className={label}>
          Unit (optional)
          <input value={current.unit} onChange={(event) => set({ unit: event.target.value })} maxLength={20} placeholder="$, %, hours" className={field} />
        </label>
        <label className={label}>
          Source (optional)
          <input value={current.source} onChange={(event) => set({ source: event.target.value })} maxLength={200} className={field} />
        </label>
      </div>
    </div>
  );
}

/** The fields of one slide, for the layout it uses. */
export default function SlideEditor({ slide, onChange }: { slide: Slide; onChange: (next: Slide) => void }) {
  const set = (patch: Partial<Slide>) => onChange({ ...slide, ...patch });
  const has = (...layouts: SlideLayout[]) => layouts.includes(slide.layout);
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
        <label className={label}>
          Slide title
          <input value={slide.title} onChange={(event) => set({ title: event.target.value })} maxLength={160} className={field} />
        </label>
        <label className={label}>
          Layout
          <select value={slide.layout} onChange={(event) => onChange(changeLayout(slide, event.target.value as SlideLayout))} className={field}>
            {SLIDE_LAYOUTS.filter((item) => item.id !== "image" || slide.image).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
      </div>
      {has("quote") ? null : (
        <label className={label}>
          Subtitle (optional)
          <input value={slide.subtitle} onChange={(event) => set({ subtitle: event.target.value })} maxLength={300} className={field} />
        </label>
      )}
      {has("chart") ? <ChartFields chart={slide.chart} title={slide.title} onChange={(chart) => set({ chart })} /> : null}
      {has("bullets", "image", "closing", "chart") ? <Lines name={has("chart") ? "Takeaways beside the chart (optional), one per line" : "Bullets, one per line"} value={slide.bullets} onChange={(bullets) => set({ bullets })} /> : null}
      {has("two_column") ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {[0, 1].map((at) => {
            const column = slide.columns[at] ?? { heading: "", bullets: [] };
            const update = (patch: Partial<typeof column>) => set({ columns: [0, 1].map((index) => ({ ...(slide.columns[index] ?? { heading: "", bullets: [] }), ...(index === at ? patch : {}) })) });
            return (
              <div key={at} className="grid min-w-0 content-start gap-2">
                <label className={label}>
                  {at ? "Right" : "Left"} heading
                  <input value={column.heading} onChange={(event) => update({ heading: event.target.value })} maxLength={80} className={field} />
                </label>
                <Lines name={`${at ? "Right" : "Left"} bullets, one per line`} value={column.bullets} onChange={(bullets) => update({ bullets })} />
              </div>
            );
          })}
        </div>
      ) : null}
      {has("stats") ? <Pairs name="Key numbers" keys={["Number", "What it means"]} max={4} value={slide.stats.map((item) => [item.value, item.label])} onChange={(next) => set({ stats: next.map(([value, text]) => ({ value, label: text })) })} /> : null}
      {has("cards") ? <Pairs name="Cards" keys={["Heading", "Text"]} max={4} value={slide.steps.map((item) => [item.label, item.detail])} onChange={(next) => set({ steps: next.map(([text, detail]) => ({ label: text, detail })) })} /> : null}
      {has("steps") ? <Pairs name="Steps" keys={["Step", "Detail"]} max={5} value={slide.steps.map((item) => [item.label, item.detail])} onChange={(next) => set({ steps: next.map(([text, detail]) => ({ label: text, detail })) })} /> : null}
      {has("quote") ? (
        <>
          <label className={label}>
            Quote
            <textarea value={slide.quote} onChange={(event) => set({ quote: event.target.value })} rows={3} maxLength={400} className={field} />
          </label>
          <label className={label}>
            Who said it
            <input value={slide.attribution} onChange={(event) => set({ attribution: event.target.value })} maxLength={120} className={field} />
          </label>
        </>
      ) : null}
      <label className={label}>
        Speaker notes
        <textarea value={slide.notes} onChange={(event) => set({ notes: event.target.value })} rows={3} maxLength={3000} className={field} />
      </label>
    </div>
  );
}

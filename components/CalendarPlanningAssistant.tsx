"use client";

import { FormEvent, forwardRef, useEffect, useState } from "react";
import { toast } from "sonner";
import { LogoMark } from "@/components/AnimatedLogo";
import { trackClientEvent } from "@/lib/clientAnalytics";
import { formatDuration, toDateInput, toLocalIso, toTimeInput } from "@/components/calendar/calendarUtils";

type Task = { id: string; title: string };
type Availability = { workdays: number[]; startMinutes: number; endMinutes: number };
type ProposalItem = { title: string; startsAt: string; endsAt: string };
type Proposal = { id: string; title: string; deadline: string; totalMinutes: number; taskId: string | null; items: ProposalItem[] };
type DraftBlock = { key: string; title: string; date: string; start: string; end: string };
type Request = { title: string; hours: number; deadline: string; deadlineTime: string; taskId: string | null };

/** Fills the form. Leave hours or deadline out to keep what is already there. */
export type SchedulePrefill = { title: string; taskId: string | null; hours?: number; deadline?: string; deadlineTime?: string; nonce: number };

/** What the form holds right now, so "Build a plan" can pick up the same goal. */
export type ScheduleDraft = { title: string; taskId: string | null; deadline: string; deadlineTime: string; hasProposal: boolean };

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function toDraft(items: ProposalItem[]): DraftBlock[] {
  return items.map((item, index) => {
    const start = new Date(item.startsAt);
    const end = new Date(item.endsAt);
    return { key: `${index}-${item.startsAt}`, title: item.title, date: toDateInput(start), start: toTimeInput(start), end: toTimeInput(end) };
  });
}

function blockMinutes(block: DraftBlock) {
  const start = new Date(`${block.date}T${block.start}:00`).getTime();
  const end = new Date(`${block.date}T${block.end}:00`).getTime();
  return Number.isNaN(start) || Number.isNaN(end) ? 0 : Math.max(0, (end - start) / 60_000);
}

/**
 * Mate-E proposes time for a piece of work. The suggestion is a draft: edit any block,
 * remove or add blocks, ask for other times or say what to change, then approve.
 */
const CalendarPlanningAssistant = forwardRef<HTMLElement, {
  tasks: Task[];
  onApplied: () => Promise<void>;
  /** Titles of existing events that overlap a time, for warnings on edited blocks. */
  findConflicts: (start: Date, end: Date) => string[];
  prefill?: SchedulePrefill | null;
  /** Shown inside the calendar's planning card: no card or heading of its own. */
  embedded?: boolean;
  onDraftChange?: (draft: ScheduleDraft) => void;
}>(function CalendarPlanningAssistant({ tasks, onApplied, findConflicts, prefill, embedded = false, onDraftChange }, ref) {
  const [availability, setAvailability] = useState<Availability>({ workdays: [1, 2, 3, 4, 5], startMinutes: 540, endMinutes: 1020 });
  const [title, setTitle] = useState("");
  const [hours, setHours] = useState("2");
  const [deadline, setDeadline] = useState("");
  const [deadlineTime, setDeadlineTime] = useState("17:00");
  const [taskId, setTaskId] = useState("");
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [draft, setDraft] = useState<DraftBlock[]>([]);
  const [lastRequest, setLastRequest] = useState<Request | null>(null);
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState<null | "propose" | "resuggest" | "approve">(null);

  useEffect(() => {
    void fetch("/api/calendar/availability", { cache: "no-store" })
      .then(async (response) => ({ response, data: await response.json() as { ok?: boolean; availability?: Availability } }))
      .then(({ response, data }) => { if (response.ok && data.ok && data.availability) setAvailability(data.availability); })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!prefill) return;
    setTitle(prefill.title);
    setTaskId(prefill.taskId ?? "");
    if (prefill.hours !== undefined) setHours(String(prefill.hours));
    if (prefill.deadline !== undefined) {
      setDeadline(prefill.deadline);
      setDeadlineTime(prefill.deadlineTime || "17:00");
    }
    setProposal(null);
    setDraft([]);
  }, [prefill]);

  useEffect(() => {
    onDraftChange?.({ title, taskId: taskId || null, deadline, deadlineTime, hasProposal: Boolean(proposal) });
  }, [onDraftChange, title, taskId, deadline, deadlineTime, proposal]);

  async function saveAvailability() {
    const response = await fetch("/api/calendar/availability", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(availability) });
    const data = await response.json().catch(() => null) as { ok?: boolean; error?: string } | null;
    if (!response.ok || !data?.ok) throw new Error(data?.error || "Unable to save working hours.");
  }

  async function propose(request: Request, extra: { previousProposalId?: string; instruction?: string } = {}) {
    const response = await fetch("/api/calendar/proposals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: request.title,
        hours: request.hours,
        deadline: new Date(`${request.deadline}T${request.deadlineTime || "17:00"}:00`).toISOString(),
        taskId: request.taskId,
        timeZone: timeZone(),
        ...extra,
      }),
    });
    const data = await response.json().catch(() => null) as { ok?: boolean; proposal?: Proposal; error?: string } | null;
    if (!response.ok || !data?.ok || !data.proposal) throw new Error(data?.error || "Unable to suggest time.");
    setProposal(data.proposal);
    setDraft(toDraft(data.proposal.items));
    setLastRequest(request);
  }

  async function requestProposal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("propose");
    try {
      await saveAvailability();
      await propose({ title, hours: Number(hours), deadline, deadlineTime, taskId: taskId || null });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to suggest time.");
    } finally {
      setBusy(null);
    }
  }

  async function resuggest(withInstruction: boolean) {
    if (!lastRequest || !proposal) return;
    setBusy("resuggest");
    try {
      await propose(lastRequest, { previousProposalId: proposal.id, ...(withInstruction && instruction.trim() ? { instruction: instruction.trim() } : {}) });
      if (withInstruction) setInstruction("");
      trackClientEvent("scheduling_proposal_rejected", { proposalId: proposal.id, reason: withInstruction ? "instruction" : "other_times" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to suggest other times.");
    } finally {
      setBusy(null);
    }
  }

  async function approve() {
    if (!proposal) return;
    const invalid = draft.find((block) => blockMinutes(block) <= 0 || !block.title.trim());
    if (invalid) return toast.error("Each block needs a title and an end time after its start.");
    setBusy("approve");
    try {
      const items = draft.map((block) => ({ title: block.title.trim(), startsAt: toLocalIso(block.date, block.start), endsAt: toLocalIso(block.date, block.end) }));
      const response = await fetch(`/api/calendar/proposals/${proposal.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items, timeZone: timeZone() }),
      });
      const data = await response.json().catch(() => null) as { ok?: boolean; created?: number; alreadyApproved?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Unable to add the time blocks.");
      await onApplied();
      setProposal(null);
      setDraft([]);
      toast.success(data.alreadyApproved ? "This suggestion was already added." : `${data.created || 0} time block${data.created === 1 ? "" : "s"} added to your calendar.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to add the time blocks.");
    } finally {
      setBusy(null);
    }
  }

  function updateBlock(key: string, patch: Partial<DraftBlock>) {
    setDraft((current) => current.map((block) => (block.key === key ? { ...block, ...patch } : block)));
  }

  function addBlock() {
    const last = draft[draft.length - 1];
    const date = last ? last.date : toDateInput(new Date());
    setDraft((current) => [...current, { key: `new-${Date.now()}`, title: proposal?.title || title, date, start: "09:00", end: "10:00" }]);
  }

  const scheduledMinutes = draft.reduce((sum, block) => sum + blockMinutes(block), 0);
  const requestedMinutes = proposal?.totalMinutes ?? 0;

  return (
    <section ref={ref} id="schedule-assistant" className={embedded ? "scroll-mt-24" : "scroll-mt-24 rounded-[2rem] border border-teal-200 bg-teal-50/50 p-5 shadow-sm"}>
      {embedded ? null : (
        <>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-800">Schedule with Mate-E</p>
          <h3 className="mt-1 text-xl font-semibold text-slate-950">Find time for a piece of work</h3>
        </>
      )}
      <div className={`flex items-start gap-3 ${embedded ? "" : "mt-2"}`}>
        <LogoMark busy={busy === "propose" || busy === "resuggest"} />
        <p className="text-sm leading-6 text-slate-600">Tell Mate-E what needs time and when it’s due. It finds a free slot around everything on your calendar, and you can edit the suggestion before anything is added.</p>
      </div>

      <form onSubmit={requestProposal} className="mt-4 grid gap-3">
        <label className="text-sm font-medium text-slate-800">What needs time?<input required value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Draft the final report" className={inputClass} /></label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm font-medium text-slate-800">Hours needed<input required min="0.5" max="80" step="0.5" type="number" value={hours} onChange={(event) => setHours(event.target.value)} className={inputClass} /></label>
          <div className="text-sm font-medium text-slate-800">Finish by<div className="mt-1.5 flex gap-2"><input required type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} aria-label="Finish by date" className={`${compactInput} min-w-0 flex-1`} /><input required type="time" step={900} value={deadlineTime} onChange={(event) => setDeadlineTime(event.target.value)} aria-label="Finish by time" className={`${compactInput} w-36 shrink-0`} /></div></div>
          <label className="text-sm font-medium text-slate-800">For goal<select value={taskId} onChange={(event) => setTaskId(event.target.value)} className={inputClass}><option value="">No goal</option>{tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}</select></label>
        </div>
        <details className="rounded-xl border border-teal-200 bg-white/70 px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium text-slate-800">Working hours: {minutesToLabel(availability.startMinutes)}–{minutesToLabel(availability.endMinutes)}, {availability.workdays.length} days a week</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium text-slate-800">Workday starts<input type="time" value={minutesToTime(availability.startMinutes)} onChange={(event) => setAvailability({ ...availability, startMinutes: timeToMinutes(event.target.value) })} className={inputClass} /></label>
            <label className="text-sm font-medium text-slate-800">Workday ends<input type="time" value={minutesToTime(availability.endMinutes)} onChange={(event) => setAvailability({ ...availability, endMinutes: timeToMinutes(event.target.value) })} className={inputClass} /></label>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 pb-1">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((label, day) => <button key={label} type="button" onClick={() => setAvailability({ ...availability, workdays: availability.workdays.includes(day) ? availability.workdays.filter((value) => value !== day) : [...availability.workdays, day].sort() })} className={availability.workdays.includes(day) ? activeClass : buttonClass}>{label}</button>)}</div>
        </details>
        <button disabled={busy !== null} type="submit" className="w-fit rounded-full bg-slate-950 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60">{busy === "propose" ? "Finding time…" : "Suggest time"}</button>
      </form>

      {proposal ? (
        <div className="mt-5 rounded-2xl border border-teal-200 bg-white p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-semibold text-slate-950">Suggested time for “{proposal.title}”</p>
            <p className={scheduledMinutes < requestedMinutes ? "text-sm text-amber-700" : "text-sm text-slate-600"}>
              {formatDuration(scheduledMinutes)} of {formatDuration(requestedMinutes)} · finish by {new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(proposal.deadline))}
            </p>
          </div>

          <div className="mt-3 space-y-2">
            {draft.map((block) => {
              const minutes = blockMinutes(block);
              const conflicts = minutes > 0 ? findConflicts(new Date(`${block.date}T${block.start}:00`), new Date(`${block.date}T${block.end}:00`)) : [];
              return (
                <div key={block.key} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <input type="date" value={block.date} onChange={(event) => updateBlock(block.key, { date: event.target.value })} aria-label="Date" className={smallInput} />
                    <input type="time" value={block.start} onChange={(event) => updateBlock(block.key, { start: event.target.value })} aria-label="Start" className={smallInput} />
                    <span className="text-slate-400">–</span>
                    <input type="time" value={block.end} onChange={(event) => updateBlock(block.key, { end: event.target.value })} aria-label="End" className={smallInput} />
                    <span className="text-xs text-slate-500">{minutes > 0 ? formatDuration(minutes) : "End must be after start"}</span>
                    <button type="button" onClick={() => setDraft((current) => current.filter((item) => item.key !== block.key))} aria-label="Remove block" className="ml-auto rounded-full px-2 py-1 text-xs font-medium text-slate-500 hover:bg-rose-50 hover:text-rose-700">Remove</button>
                  </div>
                  <input value={block.title} onChange={(event) => updateBlock(block.key, { title: event.target.value })} aria-label="Block title" className="mt-2 w-full rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-sm text-slate-800 outline-none hover:border-slate-200 focus:border-slate-400" />
                  {conflicts.length ? <p className="mt-1 text-xs text-amber-700">Overlaps {conflicts.slice(0, 2).map((name) => `“${name}”`).join(", ")}{conflicts.length > 2 ? ` and ${conflicts.length - 2} more` : ""}</p> : null}
                </div>
              );
            })}
            <button type="button" onClick={addBlock} className="rounded-full border border-dashed border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">+ Add a block</button>
          </div>

          <div className="mt-4 rounded-xl border border-teal-100 bg-teal-50/60 p-3">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-800">Want something different?</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <input
                value={instruction}
                onChange={(event) => setInstruction(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void resuggest(true); } }}
                placeholder="e.g. mornings only, not Friday, 2-hour sessions"
                className="min-w-[220px] flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-teal-600"
              />
              <button type="button" disabled={busy !== null || !instruction.trim()} onClick={() => void resuggest(true)} className="rounded-full bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50">
                {busy === "resuggest" && instruction.trim() ? "Asking…" : "Ask Mate-E"}
              </button>
              <button type="button" disabled={busy !== null} onClick={() => void resuggest(false)} className={buttonClass}>
                {busy === "resuggest" && !instruction.trim() ? "Finding…" : "Try other times"}
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button disabled={busy !== null || !draft.length} type="button" onClick={() => void approve()} className="rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60">
              {busy === "approve" ? "Adding…" : `Add ${draft.length} block${draft.length === 1 ? "" : "s"} to calendar`}
            </button>
            <button type="button" onClick={() => { trackClientEvent("scheduling_proposal_rejected", { proposalId: proposal.id }); setProposal(null); setDraft([]); }} className={buttonClass}>Discard</button>
          </div>
        </div>
      ) : null}
    </section>
  );
});

export default CalendarPlanningAssistant;

const compactInput = "rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100";
const inputClass = "mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100";
const smallInput = "rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900 outline-none focus:border-teal-600";
const buttonClass = "rounded-full border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50";
const activeClass = "rounded-full bg-teal-700 px-3 py-2 text-sm font-medium text-white";
function minutesToTime(minutes: number) { return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`; }
function minutesToLabel(minutes: number) { return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: minutes % 60 ? "2-digit" : undefined }).format(new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60)); }
function timeToMinutes(value: string) { const [h, m] = value.split(":").map(Number); return h * 60 + m; }

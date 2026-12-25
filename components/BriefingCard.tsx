"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import CardCarousel, { ExpandableText, type CardPage } from "@/components/CardCarousel";
import ScrollList from "@/components/ScrollList";
import MarkdownText from "@/components/MarkdownText";
import { OPEN_SCHEDULES_EVENT, TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import { groupSlipped, splitReviewGoals } from "@/lib/reviewGoals";

export const SCHEDULES_CHANGED_EVENT = "mate-e:schedules-changed";

export type InstructionView = {
  id: string;
  kind: string;
  title: string;
  instruction: string;
  time: string | null;
  days: number[];
  description: string;
  timeZone: string;
  nextRunAt: string | null;
  lastRunAt: string | null;
  enabled: boolean;
  emailEnabled: boolean;
  projectId: string | null;
};

type BriefingItem = { taskId: string; title: string; projectTitle: string; reasons: string[]; dueAt: string | null; slotStart: string | null; slotEnd: string | null };
type RescheduleItem = { eventId: string; date: string; title: string; goalId: string; goalTitle: string; missed: boolean; slotStart: string; slotEnd: string };
type RunView = {
  id: string;
  instructionId?: string | null;
  kind: string;
  title: string;
  body: string;
  status: string;
  createdAt: string;
  data: {
    items?: BriefingItem[];
    followUps?: Array<{ id: string; contactName: string; taskTitle: string }>;
    events?: Array<{ title: string; startsAt: string }>;
    reschedules?: RescheduleItem[];
    email?: { replies: Array<{ id: string; contactName: string; taskTitle: string; kind: string | null; note: string | null }>; overdue: number; awaiting: number; scheduledToday: number };
    timeZone?: string;
    actions?: Array<{ id: string; summary: string; status: string }>;
    // Weekly review
    goals?: Array<{ id: string; title: string; share: number | null; done: number; total: number; completedThisWeek: number; status: string; summary: string }>;
    slipped?: Array<{ taskId: string; title: string; projectTitle: string; dueAt: string }>;
    completedThisWeek?: number;
    adjustment?: string;
  } | null;
};

export type BriefingsPayload = { briefing: InstructionView; instructions: InstructionView[]; limit: number; emailWorks?: boolean; canTestEmail?: boolean; runs: RunView[]; briefingFrequency?: "daily" | "weekly" };

export function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

let inflight: Promise<BriefingsPayload | null> | null = null;

/** Both cards load the same data; share one request when they ask at the same time. */
export function fetchBriefings(): Promise<BriefingsPayload | null> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const response = await fetch(`/api/briefings?tz=${encodeURIComponent(browserTimeZone())}`, { cache: "no-store" });
      const data = (await response.json().catch(() => null)) as ({ ok?: boolean } & BriefingsPayload) | null;
      return data?.ok ? data : null;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

type ActKind = "done" | "snooze" | "calendar" | "reschedule";

/**
 * Today's briefing and recent scheduled-instruction results (build guide, Feature 3),
 * shown first on the Do page. Every briefing item has one-click Done, Snooze to tomorrow
 * and Add to calendar. Links in the briefing email land here and run the same actions.
 */
export default function BriefingCard() {
  const [payload, setPayload] = useState<BriefingsPayload | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [handled, setHandled] = useState<Record<string, ActKind>>({});
  const [selected, setSelected] = useState<string | null>(null);
  // The briefing item whose "Add to calendar" time picker is open.
  const [picking, setPicking] = useState<string | null>(null);
  const fromEmail = useRef(false);

  const load = useCallback(async () => {
    const data = await fetchBriefings().catch(() => null);
    if (data) setPayload(data);
    setLoaded(true);
    return data;
  }, []);

  // For "reschedule" the id is the missed event's id; otherwise the goal's.
  const act = useCallback(async (runId: string, taskId: string, action: ActKind) => {
    setBusy(`${taskId}:${action}`);
    try {
      const response = await fetch(`/api/briefings/${runId}/act`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "reschedule" ? { eventId: taskId, action } : { taskId, action }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; message?: string; error?: string; undo?: unknown } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "That didn't work.");
      setHandled((current) => ({ ...current, [taskId]: action }));
      window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
      toast.success(data.message || "Done.", data.undo ? {
        action: {
          label: "Undo",
          onClick: () => {
            void fetch(`/api/briefings/${runId}/act`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "undo", undo: data.undo }),
            }).then(() => {
              setHandled((current) => {
                const next = { ...current };
                delete next[taskId];
                return next;
              });
              window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
            });
          },
        },
      } : undefined);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That didn't work.");
    } finally {
      setBusy(null);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await load();
      // Arrived from the briefing email: record the open and run the clicked action once.
      if (fromEmail.current) return;
      const params = new URLSearchParams(window.location.search);
      const runId = params.get("briefing");
      if (!runId) return;
      fromEmail.current = true;
      void fetch(`/api/briefings/${runId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ seen: true }) });
      const taskId = params.get("task") || params.get("event");
      const action = params.get("act");
      // Clear the link first so a reload can't repeat the action.
      window.history.replaceState(null, "", window.location.pathname);
      // Add to calendar opens the time picker, so the time is the user's choice.
      if (taskId && action === "calendar") setPicking(taskId);
      else if (taskId && (action === "done" || action === "snooze" || action === "reschedule")) await act(runId, taskId, action);
    })();
    const onChange = () => void load();
    window.addEventListener(SCHEDULES_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(SCHEDULES_CHANGED_EVENT, onChange);
  }, [load, act]);

  async function dismiss(runId: string) {
    setPayload((current) => (current ? { ...current, runs: current.runs.filter((run) => run.id !== runId) } : current));
    await fetch(`/api/briefings/${runId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dismissed: true }) }).catch(() => undefined);
  }

  async function runBriefingNow() {
    if (!payload) return;
    setBusy("now");
    try {
      const response = await fetch(`/api/instructions/${payload.briefing.id}/run`, { method: "POST" });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; skipped?: boolean; message?: string; error?: string } | null;
      if (data?.skipped) {
        toast(data.message || "Nothing is due today.");
        return;
      }
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't build your briefing.");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't build your briefing.");
    } finally {
      setBusy(null);
    }
  }

  if (!loaded || !payload) return null;
  const briefingRun = payload.runs.find((run) => run.kind === "briefing");
  const tz = briefingRun?.data?.timeZone || payload.briefing.timeZone;
  // Only results of schedules still listed under Scheduled (a removed evening wrap-up disappears too).
  // Autopilot's own results are on the Autopilot card.
  const listed = new Set(payload.instructions.map((item) => item.id));
  const scheduled = payload.runs.filter((run) => run.kind !== "briefing" && run.kind !== "autopilot" && run.instructionId && listed.has(run.instructionId));
  const dayOf = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  const nowDate = new Date();
  const today = dayOf(nowDate);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(nowDate);
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(nowDate));
  // Show what fits the time of day: the newest result from today (the morning briefing until the
  // evening wrap-up arrives), and the weekly review only at the end of the week (Friday to Sunday).
  const latestToday = scheduled.find((run) => run.kind !== "weekly_review" && dayOf(new Date(run.createdAt)) === today) ?? null;
  const daily = latestToday && (!briefingRun || new Date(latestToday.createdAt) > new Date(briefingRun.createdAt)) ? latestToday : null;
  const weekly = ["Fri", "Sat", "Sun"].includes(weekday)
    ? scheduled.find((run) => run.kind === "weekly_review" && nowDate.getTime() - new Date(run.createdAt).getTime() < 3 * 86_400_000) ?? null
    : null;
  const otherRuns = [daily, weekly].filter((run): run is RunView => Boolean(run));
  const time = (iso: string) => new Intl.DateTimeFormat(undefined, { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));

  // A long briefing is split into pages; a short one stays on one card.
  const pages: CardPage[] = [];
  let long = false;
  if (briefingRun) {
    const { items = [], reschedules = [], email, followUps = [] } = briefingRun.data ?? {};
    pages.push({
      id: "plan",
      label: "Your plan",
      content: (
        <div className="space-y-4">
          <ExpandableText text={briefingRun.body} className="text-slate-800" />
          {items.length ? (
            <ScrollList label="Today's plan" maxHeight="26rem">
            <ol className="space-y-2">
              {items.map((item, index) => {
                const state = handled[item.taskId];
                return (
                  <li key={item.taskId} className={`rounded-2xl border border-slate-200 bg-white p-3 ${state === "done" ? "opacity-60" : ""}`}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className={`text-sm font-medium text-slate-950 ${state === "done" ? "line-through" : ""}`}>{index + 1}. {item.title}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {item.projectTitle} · {item.reasons.join(", ")}
                          {item.slotStart && item.slotEnd ? ` · suggested ${time(item.slotStart)}–${time(item.slotEnd)}` : ""}
                        </p>
                      </div>
                      {state ? (
                        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800">
                          {state === "done" ? "Done" : state === "snooze" ? "Moved to tomorrow" : "On your calendar"}
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          <ActButton label="Done" busy={busy === `${item.taskId}:done`} onClick={() => void act(briefingRun.id, item.taskId, "done")} />
                          <ActButton label="Snooze to tomorrow" busy={busy === `${item.taskId}:snooze`} onClick={() => void act(briefingRun.id, item.taskId, "snooze")} />
                          <ActButton label="Add to calendar" busy={false} onClick={() => setPicking(picking === item.taskId ? null : item.taskId)} />
                        </div>
                      )}
                    </div>
                    {!state && picking === item.taskId ? (
                      <CalendarPicker
                        runId={briefingRun.id}
                        item={item}
                        timeZone={tz}
                        onCancel={() => setPicking(null)}
                        onAdded={() => {
                          setPicking(null);
                          setHandled((current) => ({ ...current, [item.taskId]: "calendar" }));
                        }}
                        onUndone={() => setHandled((current) => {
                          const next = { ...current };
                          delete next[item.taskId];
                          return next;
                        })}
                      />
                    ) : null}
                  </li>
                );
              })}
            </ol>
            </ScrollList>
          ) : null}
        </div>
      ),
    });
    if (reschedules.length) {
      pages.push({
        id: "missed",
        label: "Catch up",
        content: (
            <ScrollList label="Sessions to catch up on" maxHeight="24rem">
            <ul className="space-y-2">
              {reschedules.map((item) => {
                const day = new Intl.DateTimeFormat(undefined, { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(new Date(item.slotStart));
                return (
                  <li key={item.eventId} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/60 p-3">
                    <p className="min-w-0 text-sm text-amber-950">
                      {item.missed ? "Missed" : "Not checked off"}: <span className="font-medium">{item.title}</span>
                      {item.title !== item.goalTitle ? <span className="text-amber-900/80"> · {item.goalTitle}</span> : null}
                    </p>
                    {handled[item.eventId] ? (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800">Moved</span>
                    ) : (
                      <ActButton label={`Move to ${day}, ${time(item.slotStart)}`} busy={busy === `${item.eventId}:reschedule`} onClick={() => void act(briefingRun.id, item.eventId, "reschedule")} />
                    )}
                  </li>
                );
              })}
            </ul>
            </ScrollList>
        ),
      });
    }
    if (email) {
      pages.push({ id: "email", label: "Email", content: <EmailSummary email={email} /> });
    } else if (followUps.length) {
      pages.push({
        id: "email",
        label: "Follow-ups",
        content: (
            <p className="text-xs text-slate-600">
              Follow up with {followUps.map((item) => `${item.contactName} (${item.taskTitle})`).join(", ")}.{" "}
              <a href="#follow-ups-heading" className="font-medium text-teal-800 hover:underline">Draft the nudge</a>
            </p>
        ),
      });
    }
    long = pages.length > 1 && items.length + reschedules.length + (email?.replies.length ?? 0) > 3;
  }

  // One card for the time of day, plus a tab for the weekly review at the end of the week. With no
  // briefing yet this morning, it offers "Plan my day now".
  const tabs = [
    ...(daily ? [] : briefingRun ? [{ id: briefingRun.id, label: "Morning briefing", at: briefingRun.createdAt }] : payload.briefing.enabled && hour < 17 ? [{ id: "briefing", label: "Morning briefing", at: null }] : []),
    ...otherRuns.map((run) => ({ id: run.id, label: runLabel(run, payload.instructions), at: run.createdAt })),
  ];
  const current = tabs.find((tab) => tab.id === selected) ?? tabs[0] ?? null;
  const shownRuns = otherRuns.filter((run) => run.id === current?.id);

  return (
    <div className="flex flex-col gap-3">
      {tabs.length > 1 ? (
        <div role="tablist" aria-label="Scheduled briefings" className="button-row -mt-3.5 flex flex-nowrap gap-1.5">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={tab.id === current?.id}
              onClick={() => setSelected(tab.id)}
              className={`shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-medium shadow-sm transition-colors ${tab.id === current?.id ? "border-transparent bg-gradient-to-r from-teal-900 to-teal-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:text-teal-900"}`}
            >
              {tab.label}
              {tab.at ? <span className={`ml-1.5 font-normal ${tab.id === current?.id ? "text-white/80" : "text-slate-500"}`}>{new Date(tab.at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}</span> : null}
            </button>
          ))}
        </div>
      ) : null}

      {current && briefingRun && current.id === briefingRun.id ? (
        <section aria-labelledby="briefing-heading" className="ai-glow rounded-[1.75rem] border border-teal-200 bg-gradient-to-br from-teal-50 to-white p-6 shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-800">Morning briefing</p>
              <h2 id="briefing-heading" className="mt-1 text-lg font-semibold text-slate-950">{briefingRun.title}</h2>
            </div>
            <button type="button" onClick={() => void dismiss(briefingRun.id)} className="text-xs font-medium text-slate-600 hover:underline">Dismiss</button>
          </div>
          <div className="mt-3">
          {long ? <CardCarousel pages={pages} label="Morning briefing" /> : <div className="space-y-3">{pages.map((page) => <div key={page.id}>{page.content}</div>)}</div>}
          </div>
        </section>
      ) : null}

      {current && !briefingRun && current.id === "briefing" ? (
        <section className="ai-card flex flex-wrap items-center justify-between gap-3 rounded-[1.5rem] border border-slate-200 bg-white px-5 py-4 shadow-sm">
          <p className="text-sm text-slate-700">
            <span className="font-medium text-slate-950">Morning briefing</span> ·{" "}
            {payload.briefingFrequency === "weekly" ? (
              <>
                Mondays on the Free plan{payload.emailWorks && payload.briefing.emailEnabled ? ", by email and here" : ", here on the Do page"}.{" "}
                <a href="/billing" className="font-medium text-teal-800 hover:underline">Get it every day with Premium</a>.
              </>
            ) : (
              <>{payload.briefing.description}{payload.emailWorks && payload.briefing.emailEnabled ? ", by email and here" : ", here on the Do page"}.</>
            )}
          </p>
          <button
            type="button"
            onClick={() => void runBriefingNow()}
            disabled={busy === "now"}
            className="rounded-full border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-medium text-teal-900 hover:bg-teal-100 disabled:opacity-60"
          >
            {busy === "now" ? "Planning your day…" : "Plan my day now"}
          </button>
        </section>
      ) : null}

      {!tabs.length ? (
        <section className="ai-card flex flex-wrap items-center justify-between gap-3 rounded-[1.5rem] border border-slate-200 bg-white px-5 py-4 shadow-sm">
          <p className="text-sm text-slate-700">Nothing here, head to schedule to schedule something!</p>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event(OPEN_SCHEDULES_EVENT))}
            className="rounded-full border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-medium text-teal-900 hover:bg-teal-100"
          >
            Open Scheduled
          </button>
        </section>
      ) : null}

      {shownRuns.map((run) => run.kind === "weekly_review" && run.status === "READY" ? (
        <WeeklyReviewRun key={run.id} run={run} onDismiss={() => void dismiss(run.id)} />
      ) : (
        <section
          key={run.id}
          aria-labelledby={`run-${run.id}`}
          className={run.status === "FAILED" ? "rounded-[1.5rem] border border-amber-200 bg-amber-50/60 p-5 shadow-sm" : "ai-glow rounded-[1.75rem] border border-cyan-200 bg-gradient-to-br from-cyan-50 to-white p-6 shadow-sm"}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className={`text-xs font-semibold uppercase tracking-[0.16em] ${run.status === "FAILED" ? "text-amber-800" : "text-cyan-800"}`}>
                Scheduled · {new Date(run.createdAt).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}
              </p>
              <h3 id={`run-${run.id}`} className="mt-1 text-lg font-semibold text-slate-950">{run.title}</h3>
            </div>
            <button type="button" onClick={() => void dismiss(run.id)} className="text-xs font-medium text-slate-600 hover:underline">Dismiss</button>
          </div>
          <div className="mt-3">
            {run.status === "FAILED" ? <p className="text-sm leading-6 text-amber-800">{run.body}</p> : <RunText text={run.body} />}
          </div>
          {run.data?.actions?.length ? (
            <div className="mt-3 rounded-2xl border border-cyan-100 bg-white/80 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">What Mate-E did</p>
              <ScrollList label="What Mate-E did" maxHeight="12rem" className="mt-1.5">
              <ul className="space-y-1">
                {run.data.actions.map((action) => (
                  <li key={action.id} className="flex gap-2 text-sm text-slate-700"><span aria-hidden="true" className="text-cyan-600">✓</span><span>{action.summary}{action.status === "PROPOSED" ? " (waiting for your approval in the assistant)" : ""}</span></li>
                ))}
              </ul>
              </ScrollList>
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
}

/** The tab name for a scheduled result: its instruction's name ("Evening wrap-up"), or the review's. */
function runLabel(run: RunView, instructions: InstructionView[]) {
  if (run.kind === "weekly_review") return "Weekly review";
  const name = instructions.find((item) => item.id === run.instructionId)?.title || run.title;
  return name.length > 32 ? `${name.slice(0, 31).trimEnd()}…` : name;
}

/** A scheduled run's reply, with its formatting (bold, lists), shortened when it is long. */
function RunText({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 600;
  return (
    <div>
      <div className={long && !open ? "max-h-56 overflow-hidden [mask-image:linear-gradient(to_bottom,black_70%,transparent)]" : ""}>
        <MarkdownText text={text} className="space-y-2.5 text-sm leading-6 text-slate-800" />
      </div>
      {long ? (
        <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className="mt-1 text-xs font-medium text-cyan-800 hover:underline">
          {open ? "Show less" : "Read more"}
        </button>
      ) : null}
    </div>
  );
}

/** Past this many goals, the review splits into pages (overview, goals, slipped…). */
const GOALS_PER_PAGE = 4;
const TITLES_SHOWN = 5;


/** A short list of titles; the rest open on request. */
function TitleList({ heading, items }: { heading: string; items: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="text-sm font-medium text-slate-950">{heading}</p>
      <ScrollList label={heading} maxHeight="16rem" className="mt-2">
      <ul className="space-y-1.5 text-sm text-slate-700">
        {(open ? items : items.slice(0, TITLES_SHOWN)).map((item, index) => (
          <li key={`${index}-${item}`} className="flex gap-2"><span aria-hidden="true" className="text-indigo-400">•</span>{item}</li>
        ))}
      </ul>
      </ScrollList>
      {items.length > TITLES_SHOWN ? (
        <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className="mt-2 text-xs font-medium text-indigo-800 hover:underline">
          {open ? "Show less" : `Show ${items.length - TITLES_SHOWN} more`}
        </button>
      ) : null}
    </div>
  );
}

/** The Friday weekly review (build guide, Feature 6): progress per goal, what slipped, one adjustment. */
function WeeklyReviewRun({ run, onDismiss }: { run: RunView; onDismiss: () => void }) {
  // Seeing it on the Do page counts as opening it (the guide measures review opens).
  useEffect(() => {
    void fetch(`/api/briefings/${run.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ seen: true }) }).catch(() => undefined);
  }, [run.id]);
  const goals = run.data?.goals ?? [];
  const { active, unscheduled } = splitReviewGoals(goals);
  const slipped = groupSlipped(run.data?.slipped ?? []);
  const attention = active.filter((goal) => goal.status === "behind" || goal.status === "past_target").length;
  const stats = [
    { label: "events done", value: run.data?.completedThisWeek ?? 0 },
    { label: attention === 1 ? "goal needs attention" : "goals need attention", value: attention },
    { label: "slipped", value: slipped.length },
  ];
  const tone = (status: string) =>
    status === "behind" || status === "past_target" ? "text-amber-800" : status === "done" ? "text-emerald-700" : "text-slate-600";
  const pages: CardPage[] = [
    {
      id: "overview",
      label: "Overview",
      content: (
        <div className="space-y-4">
          <ExpandableText text={run.body} className="text-slate-800" />
          <dl className="grid grid-cols-3 gap-2">
            {stats.map((stat) => (
              <div key={stat.label} className="flex flex-col-reverse justify-end rounded-2xl border border-slate-200 bg-white p-3 text-center">
                <dt className="text-xs text-slate-600">{stat.label}</dt>
                <dd className="text-xl font-semibold text-indigo-950">{stat.value}</dd>
              </div>
            ))}
          </dl>
          {run.data?.adjustment ? (
            <p className="rounded-2xl bg-indigo-100/60 px-4 py-3 text-sm text-indigo-950">
              <span className="font-semibold">Next week:</span> {run.data.adjustment}
            </p>
          ) : null}
        </div>
      ),
    },
    ...(active.length ? [{
      id: "goals",
      label: `Goals (${active.length})`,
      content: (
        <ScrollList label="Goals this week" maxHeight="26rem">
        <ul className="grid gap-2 sm:grid-cols-2">
          {active.map((goal) => {
            const percent = goal.share === null ? null : Math.round(goal.share * 100);
            return (
              <li key={goal.id} className="rounded-2xl border border-slate-200 bg-white p-3">
                <p className="line-clamp-2 text-sm font-medium text-slate-950">{goal.title}</p>
                <p className={`mt-0.5 text-xs ${tone(goal.status)}`}>
                  {goal.status === "past_target" ? "Past its date · " : ""}{goal.summary}
                </p>
                {percent !== null ? (
                  <div className="mt-2 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-indigo-500" style={{ width: `${percent}%` }} /></div>
                ) : null}
              </li>
            );
          })}
        </ul>
        </ScrollList>
      ),
    }] : []),
  ];
  if (slipped.length) {
    pages.push({ id: "slipped", label: "Slipped", content: <TitleList heading="Slipped this week" items={slipped.map((item) => (item.count > 1 ? `${item.title} (${item.count} times)` : item.title))} /> });
  }
  if (unscheduled.length) {
    pages.push({ id: "unscheduled", label: "Not scheduled yet", content: <TitleList heading="Nothing on the calendar yet" items={unscheduled.map((goal) => goal.title)} /> });
  }
  const long = goals.length > GOALS_PER_PAGE || slipped.length > 3 || pages.length > 2;

  return (
    <section aria-labelledby={`review-${run.id}`} className="ai-glow rounded-[1.75rem] border border-indigo-200 bg-gradient-to-br from-indigo-50 to-white p-6 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-indigo-800">Weekly review</p>
          <h2 id={`review-${run.id}`} className="mt-1 text-lg font-semibold text-slate-950">{run.title}</h2>
        </div>
        <button type="button" onClick={onDismiss} className="text-xs font-medium text-slate-600 hover:underline">Dismiss</button>
      </div>
      <div className="mt-3">
        {long ? <CardCarousel pages={pages} label="Weekly review" accent="indigo" /> : <div className="space-y-4">{pages.map((page) => <div key={page.id}>{page.content}</div>)}</div>}
      </div>
    </section>
  );
}

const LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240];

function lengthLabel(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** Date (YYYY-MM-DD) and time (HH:MM) of an instant in a time zone, for the date and time inputs. */
function localParts(date: Date, timeZone: string) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
  return { date: day, time: clock };
}

/** 12-hour label for "HH:MM" plus minutes, e.g. "10:45 AM" (and "next day" past midnight). */
function endLabel(time: string, minutes: number) {
  const [h, m] = time.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return "";
  const total = h * 60 + m + minutes;
  const clock = total % 1440;
  const hour = Math.floor(clock / 60);
  const label = `${hour % 12 || 12}:${String(clock % 60).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
  return total >= 1440 ? `${label} the next day` : label;
}

type Conflict = { conflicts: Array<{ title: string }>; alternatives: Array<{ start: string; end: string }> };

/**
 * Add a briefing item to the calendar at a time the user picks: filled in with the suggested
 * time (or the next quarter hour once that has passed), with the date, start and length editable.
 */
function CalendarPicker({ runId, item, timeZone, onCancel, onAdded, onUndone }: {
  runId: string;
  item: BriefingItem;
  timeZone: string;
  onCancel: () => void;
  onAdded: () => void;
  onUndone: () => void;
}) {
  const [initial] = useState(() => {
    const now = Date.now();
    const start = item.slotStart ? new Date(item.slotStart) : null;
    const end = item.slotEnd ? new Date(item.slotEnd) : null;
    const minutes = start && end ? Math.max(5, Math.round((end.getTime() - start.getTime()) / 60_000)) : 45;
    const suggested = Boolean(start && start.getTime() > now);
    const from = suggested && start ? start : new Date(Math.ceil(now / 900_000) * 900_000);
    return { ...localParts(from, timeZone), minutes, suggested };
  });
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [minutes, setMinutes] = useState(initial.minutes);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lengths = LENGTHS.includes(minutes) ? LENGTHS : [...LENGTHS, minutes].sort((a, b) => a - b);
  const clock = (iso: string) => new Intl.DateTimeFormat(undefined, { timeZone, weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  const zoneNote = timeZone !== browserTimeZone() ? ` (${timeZone.replace(/_/g, " ")} time)` : "";

  async function save(allowConflict: boolean, values = { date, time, minutes }) {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/briefings/${runId}/act`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId: item.taskId, action: "calendar", ...values, allowConflict }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; message?: string; error?: string; undo?: unknown; conflict?: Conflict } | null;
      if (response.status === 409 && data?.conflict) {
        setConflict(data.conflict);
        return;
      }
      if (!response.ok || !data?.ok) throw new Error(data?.error || "That didn't work.");
      window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
      onAdded();
      toast.success(data.message || "Added to your calendar.", data.undo ? {
        action: {
          label: "Undo",
          onClick: () => {
            void fetch(`/api/briefings/${runId}/act`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "undo", undo: data.undo }),
            }).then(() => {
              onUndone();
              window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
            });
          },
        },
      } : undefined);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That didn't work.");
    } finally {
      setSaving(false);
    }
  }

  function pickAlternative(slot: { start: string; end: string }) {
    const parts = localParts(new Date(slot.start), timeZone);
    const length = Math.max(5, Math.round((new Date(slot.end).getTime() - new Date(slot.start).getTime()) / 60_000));
    setDate(parts.date);
    setTime(parts.time);
    setMinutes(length);
    setConflict(null);
    void save(false, { date: parts.date, time: parts.time, minutes: length });
  }

  const field = "rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900";
  return (
    <form
      className="mt-3 rounded-xl border border-teal-200 bg-teal-50/50 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        setConflict(null);
        void save(false);
      }}
    >
      <p className="text-xs text-slate-600">
        {initial.suggested ? "Filled in with the suggested time. Change anything you like." : item.slotStart ? "The suggested time has passed. Pick a new one." : "Pick a time."}
      </p>
      <div className="mt-2 flex flex-wrap items-start gap-2">
        <label className="text-xs font-medium text-slate-700">
          Day
          <input type="date" required value={date} onChange={(event) => { setDate(event.target.value); setConflict(null); }} className={`${field} mt-1 block`} />
        </label>
        <label className="text-xs font-medium text-slate-700">
          Starts
          <input type="time" required step={300} value={time} onChange={(event) => { setTime(event.target.value); setConflict(null); }} className={`${field} mt-1 block`} />
        </label>
        <label className="text-xs font-medium text-slate-700">
          For
          <select value={minutes} onChange={(event) => { setMinutes(Number(event.target.value)); setConflict(null); }} className={`${field} mt-1 block h-[2.375rem]`}>
            {lengths.map((value) => <option key={value} value={value}>{lengthLabel(value)}</option>)}
          </select>
        </label>
      </div>
      <p className="mt-2 text-xs text-slate-500">{time ? `Ends at ${endLabel(time, minutes)}${zoneNote}` : ""}</p>
      {conflict ? (
        <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-950" role="alert">
          <p>This overlaps {conflict.conflicts.map((entry) => `"${entry.title}"`).join(", ")}.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {conflict.alternatives.map((slot) => (
              <ActButton key={slot.start} label={`Use ${clock(slot.start)} instead`} busy={saving} onClick={() => pickAlternative(slot)} />
            ))}
            <ActButton label="Add anyway" busy={saving} onClick={() => void save(true)} />
          </div>
        </div>
      ) : null}
      {error ? <p className="mt-2 text-xs text-red-700" role="alert">{error}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="submit" disabled={saving} className="rounded-full bg-slate-950 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
          {saving ? "Adding…" : "Add to calendar"}
        </button>
        <button type="button" onClick={onCancel} className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
          Cancel
        </button>
      </div>
    </form>
  );
}

function ActButton({ label, busy, onClick }: { label: string; busy: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
    >
      {busy ? "…" : label}
    </button>
  );
}

type EmailBriefingView = { replies: Array<{ id: string; contactName: string; taskTitle: string; kind: string | null; note: string | null }>; overdue: number; awaiting: number; scheduledToday: number };

/** The briefing's email line: replies to deal with, nudges due, who's still to answer, what goes out today. */
function EmailSummary({ email }: { email: EmailBriefingView }) {
  const counts = [
    email.replies.length ? `${email.replies.length} new ${email.replies.length === 1 ? "reply" : "replies"}` : null,
    email.overdue ? `${email.overdue} to nudge` : null,
    email.awaiting ? `${email.awaiting} awaiting a reply` : null,
    email.scheduledToday ? `${email.scheduledToday} scheduled to send today` : null,
  ].filter(Boolean);
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2">
      <p className="text-xs text-slate-700">
        <span className="font-semibold text-slate-900">Email</span> · {counts.join(" · ")}{" "}
        <a href="#follow-ups-heading" className="font-medium text-teal-800 hover:underline">Open Waiting on</a>
      </p>
      {email.replies.length ? (
        <ScrollList label="New replies" maxHeight="9rem" className="mt-1">
        <ul className="space-y-0.5 text-xs text-slate-700">
          {email.replies.map((reply) => (
            <li key={reply.id}>
              <span className="font-medium text-slate-900">{reply.contactName}</span>
              {reply.kind === "action" ? " asked you to: " : " replied"}
              {reply.kind === "action" ? reply.note ?? "reply" : reply.note ? `: ${reply.note}` : ""}
              <span className="text-slate-500"> · {reply.taskTitle}</span>
            </li>
          ))}
        </ul>
        </ScrollList>
      ) : null}
    </div>
  );
}

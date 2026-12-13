"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  readWorkspaceContext,
  updateWorkspaceContext,
  type WorkspacePlanScheduleItem,
} from "@/lib/workspaceContext";
import type { UsageEntitlement } from "@/lib/subscriptionAccess";

type ExecutionPhase = {
  title: string;
  owner: string;
  window: string;
  status: "ready" | "watch" | "blocked";
  blockers: string[];
};

type ExecutionArtifact = {
  kind: "execution-plan";
  title: string;
  summary: string;
  metaLine: string;
  signal: string;
  ready: true;
  primaryCta: string;
  phases: ExecutionPhase[];
  milestones: string[];
  criticalPath: string[];
  feed: Array<{ title: string; body: string; tone: "risk" | "attention" | "stable" }>;
};

type ScheduleItem = WorkspacePlanScheduleItem;
type ScheduleAssistIntent = "optimize" | "conflicts" | "compress";

type ScheduleAssistResponse = {
  ok: boolean;
  suggestion?: {
    summary: string;
    insights: string[];
    items: ScheduleItem[];
  };
  entitlement?: UsageEntitlement | null;
  error?: string;
};

type CalendarShareResponse = {
  ok: boolean;
  url?: string;
  error?: string;
};

type TimelineDragState =
  | {
      kind: "move";
      itemId: string;
      startY: number;
      originStartMinutes: number;
      durationMinutes: number;
    }
  | {
      kind: "resize";
      itemId: string;
      startY: number;
      originEndMinutes: number;
      startMinutes: number;
    };

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const TIMELINE_START_HOUR = 7;
const TIMELINE_END_HOUR = 21;
const TIMELINE_HOUR_HEIGHT = 64;
const SNAP_MINUTES = 30;

export default function WorkspacePlanCalendar({ artifact, compact = false }: { artifact: ExecutionArtifact; compact?: boolean }) {
  const scheduleKey = slugify(artifact.title || "workspace-schedule");
  const seedKey = JSON.stringify({
    title: artifact.title,
    phases: artifact.phases,
    milestones: artifact.milestones,
    criticalPath: artifact.criticalPath,
  });
  const [items, setItems] = useState<ScheduleItem[]>(() => getSeededScheduleItems(artifact));
  const [selectedId, setSelectedId] = useState<string | null>(() => getSeededScheduleItems(artifact)[0]?.id ?? null);
  const [selectedDate, setSelectedDate] = useState(
    () => getSeededScheduleItems(artifact)[0]?.date ?? toDateInputValue(new Date())
  );
  const [appointmentTitle, setAppointmentTitle] = useState("");
  const [appointmentStart, setAppointmentStart] = useState("09:00");
  const [appointmentEnd, setAppointmentEnd] = useState("10:00");
  const [appointmentOwner, setAppointmentOwner] = useState("");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [assistLoading, setAssistLoading] = useState<ScheduleAssistIntent | null>(null);
  const [shareLoading, setShareLoading] = useState(false);
  const [publicShareUrl, setPublicShareUrl] = useState<string | null>(null);
  const [assistSummary, setAssistSummary] = useState(artifact.summary);
  const [assistInsights, setAssistInsights] = useState<string[]>(artifact.criticalPath.slice(0, 3));
  const [entitlement, setEntitlement] = useState<UsageEntitlement | null>(null);
  const [visibleMonth, setVisibleMonth] = useState<Date>(() => {
    const seeded = getSeededScheduleItems(artifact)[0];
    return startOfMonth(parseDateInput(seeded?.date) || new Date());
  });
  const timelineDragRef = useRef<TimelineDragState | null>(null);
  const appointmentTitleRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const nextItems = getSeededScheduleItems(artifact);
    const nextDate = nextItems[0]?.date ?? toDateInputValue(new Date());
    setItems(nextItems);
    setSelectedId(nextItems[0]?.id ?? null);
    setSelectedDate(nextDate);
    setVisibleMonth(startOfMonth(parseDateInput(nextDate) || new Date()));
    setAssistSummary(artifact.summary);
    setAssistInsights(artifact.criticalPath.slice(0, 3));
  }, [seedKey, artifact]);

  useEffect(() => {
    updateWorkspaceContext((current) => ({
      ...current,
      planSchedule: {
        title: scheduleKey,
        items,
        updatedAt: new Date().toISOString(),
      },
    }));
  }, [items, scheduleKey]);

  useEffect(() => {
    let cancelled = false;

    async function loadEntitlement() {
      try {
        const response = await fetch("/api/workspace/schedule-assist", { method: "GET", cache: "no-store" });
        const data = (await safeJson(response)) as ScheduleAssistResponse | null;
        if (!cancelled && response.ok && data?.entitlement) {
          setEntitlement(data.entitlement);
        }
      } catch {
        return;
      }
    }

    void loadEntitlement();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    function handlePointerMove(event: MouseEvent) {
      const current = timelineDragRef.current;
      if (!current) return;
      const deltaMinutes = Math.round(((event.clientY - current.startY) / (TIMELINE_HOUR_HEIGHT / 60)) / SNAP_MINUTES) * SNAP_MINUTES;

      if (current.kind === "move") {
        const nextStart = clampMinutes(current.originStartMinutes + deltaMinutes, TIMELINE_START_HOUR * 60, TIMELINE_END_HOUR * 60 - current.durationMinutes);
        const nextEnd = nextStart + current.durationMinutes;
        updateItemById(current.itemId, {
          start: toTimeString(nextStart),
          end: toTimeString(nextEnd),
        });
        return;
      }

      const nextEnd = clampMinutes(current.originEndMinutes + deltaMinutes, current.startMinutes + SNAP_MINUTES, TIMELINE_END_HOUR * 60);
      updateItemById(current.itemId, {
        end: toTimeString(nextEnd),
      });
    }

    function handlePointerUp() {
      timelineDragRef.current = null;
    }

    window.addEventListener("mousemove", handlePointerMove);
    window.addEventListener("mouseup", handlePointerUp);
    return () => {
      window.removeEventListener("mousemove", handlePointerMove);
      window.removeEventListener("mouseup", handlePointerUp);
    };
  }, []);

  const sortedItems = useMemo(
    () => [...items].sort((left, right) => `${left.date}-${left.start}`.localeCompare(`${right.date}-${right.start}`)),
    [items]
  );
  const selectedItem = selectedId ? sortedItems.find((item) => item.id === selectedId) || null : null;
  const dayItems = sortedItems.filter((item) => item.date === selectedDate);
  const monthCells = useMemo(() => buildMonthCells(visibleMonth), [visibleMonth]);
  const todayIso = toDateInputValue(new Date());
  const timelineHours = useMemo(
    () => Array.from({ length: TIMELINE_END_HOUR - TIMELINE_START_HOUR + 1 }, (_, index) => TIMELINE_START_HOUR + index),
    []
  );
  const totalConflicts = useMemo(() => {
    const grouped = new Map<string, ScheduleItem[]>();
    for (const item of sortedItems) {
      grouped.set(item.date, [...(grouped.get(item.date) || []), item]);
    }
    return [...grouped.values()].reduce((count, group) => count + getConflictCount(group), 0);
  }, [sortedItems]);
  const readyCount = sortedItems.filter((item) => item.status === "ready").length;
  const watchCount = sortedItems.filter((item) => item.status === "watch").length;
  const blockedCount = sortedItems.filter((item) => item.status === "blocked").length;
  const totalScheduledHours = sortedItems.reduce((sum, item) => sum + Math.max(0, toMinutes(item.end) - toMinutes(item.start)), 0) / 60;
  const selectedDateConflictCount = getConflictCount(dayItems);

  function updateItemById(itemId: string, patch: Partial<ScheduleItem>) {
    setItems((current) => current.map((item) => (item.id === itemId ? { ...item, ...patch } : item)));
  }

  function updateSelectedItem(patch: Partial<ScheduleItem>) {
    if (!selectedItem) return;
    updateItemById(selectedItem.id, patch);
    if (patch.date) {
      setSelectedDate(patch.date);
      const parsed = parseDateInput(patch.date);
      if (parsed) setVisibleMonth(startOfMonth(parsed));
    }
  }

  function addAppointment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = appointmentTitle.trim();
    if (!title) {
      toast.error("Add an appointment title.");
      appointmentTitleRef.current?.focus();
      return;
    }
    if (toMinutes(appointmentEnd) <= toMinutes(appointmentStart)) {
      toast.error("The end time must be after the start time.");
      return;
    }

    const anchorDate = selectedDate || toDateInputValue(new Date());
    const nextItem: ScheduleItem = {
      id: `custom-${Date.now()}`,
      title,
      date: anchorDate,
      start: appointmentStart,
      end: appointmentEnd,
      owner: appointmentOwner.trim() || selectedItem?.owner || "Owner",
      lane: "task",
      notes: "",
      status: "ready",
    };
    setItems((current) => [...current, nextItem]);
    setSelectedId(nextItem.id);
    setAppointmentTitle("");
    setAppointmentOwner("");
    const parsed = parseDateInput(anchorDate);
    if (parsed) {
      setSelectedDate(anchorDate);
      setVisibleMonth(startOfMonth(parsed));
    }
    toast.success("Appointment added to your calendar.");
  }

  function focusAppointmentForm() {
    appointmentTitleRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    appointmentTitleRef.current?.focus();
  }

  function moveItemToDate(itemId: string, nextDate: string) {
    updateItemById(itemId, { date: nextDate });
    setSelectedId(itemId);
    setSelectedDate(nextDate);
    const parsed = parseDateInput(nextDate);
    if (parsed) {
      setVisibleMonth(startOfMonth(parsed));
    }
  }

  function removeSelectedItem() {
    if (!selectedItem) return;
    const nextItems = sortedItems.filter((item) => item.id !== selectedItem.id);
    setItems(nextItems);
    setSelectedId(nextItems[0]?.id ?? null);
    if (nextItems[0]) setSelectedDate(nextItems[0].date);
  }

  async function runAssist(intent: ScheduleAssistIntent) {
    setAssistLoading(intent);
    try {
      const response = await fetch("/api/workspace/schedule-assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intent,
          objective: artifact.title,
          summary: assistSummary,
          items: sortedItems,
          workspaceContext: readWorkspaceContext(),
        }),
      });
      const data = (await safeJson(response)) as ScheduleAssistResponse | null;
      if (!response.ok || !data?.ok || !data.suggestion) {
        if (data?.entitlement) setEntitlement(data.entitlement);
        throw new Error(data?.error || "AI schedule assist is unavailable right now.");
      }
      setItems(data.suggestion.items);
      setSelectedId(data.suggestion.items[0]?.id ?? null);
      if (data.suggestion.items[0]) setSelectedDate(data.suggestion.items[0].date);
      setAssistSummary(data.suggestion.summary);
      setAssistInsights(data.suggestion.insights);
      setEntitlement(data.entitlement || null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "AI schedule assist is unavailable right now.");
    } finally {
      setAssistLoading(null);
    }
  }

  function downloadCalendar() {
    const ics = buildIcsFile(sortedItems, artifact);
    downloadTextFile(`${slugify(artifact.title || "workspace-schedule")}.ics`, ics, "text/calendar;charset=utf-8");
  }

  async function shareCalendarFile() {
    const file = new File(
      [buildIcsFile(sortedItems, artifact)],
      `${slugify(artifact.title || "workspace-schedule")}.ics`,
      { type: "text/calendar;charset=utf-8" }
    );

    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ title: artifact.title, text: "Calendar from Mate-E", files: [file] });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        toast.error("Unable to open the share sheet. Download the calendar file instead.");
        return;
      }
    }

    downloadCalendar();
    toast.success("Your calendar was downloaded. Attach the .ics file to share it.");
  }

  async function createPublicShareLink() {
    if (!sortedItems.length) {
      toast.error("Add at least one appointment before creating a public link.");
      return;
    }

    setShareLoading(true);
    try {
      const response = await fetch("/api/workspace/calendar-share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: artifact.title, items: sortedItems }),
      });
      const data = (await safeJson(response)) as CalendarShareResponse | null;
      if (!response.ok || !data?.ok || !data.url) {
        throw new Error(data?.error || "Unable to create a public calendar link.");
      }

      setPublicShareUrl(data.url);
      toast.success("Read-only calendar link created.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to create a public calendar link.");
    } finally {
      setShareLoading(false);
    }
  }

  async function copyPublicShareLink() {
    if (!publicShareUrl) return;
    try {
      await navigator.clipboard.writeText(publicShareUrl);
      toast.success("Calendar link copied.");
    } catch {
      toast.error("Unable to copy the link. Select and copy it manually.");
    }
  }

  function downloadReport() {
    const report = buildScheduleReport(sortedItems, artifact, assistSummary, assistInsights);
    downloadTextFile(`${slugify(artifact.title || "workspace-schedule")}-report.md`, report, "text/markdown;charset=utf-8");
  }

  return (
    <div className={compact ? "space-y-6 pb-8" : "space-y-6 pb-32"}>
      {compact ? (
        <section className="rounded-[2rem] border border-cyan-200 bg-cyan-50/60 p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-800">Calendar</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">{artifact.title}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-700">Add appointments directly, then use the optional planner to turn your calendar into a project plan.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={downloadCalendar} className="rounded-full border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50">Export .ics</button>
            <button type="button" onClick={() => void shareCalendarFile()} className="rounded-full border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50">Share file</button>
            <button type="button" onClick={() => void createPublicShareLink()} disabled={shareLoading} className="rounded-full bg-slate-950 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60">
              {shareLoading ? "Creating link..." : "Create share link"}
            </button>
          </div>
          {publicShareUrl ? (
            <div className="mt-4 flex flex-col gap-2 rounded-2xl border border-cyan-200 bg-white p-3 sm:flex-row sm:items-center">
              <input aria-label="Public calendar link" readOnly value={publicShareUrl} className="min-w-0 flex-1 bg-transparent text-sm text-slate-700 outline-none" />
              <button type="button" onClick={() => void copyPublicShareLink()} className="rounded-full border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-slate-50">Copy link</button>
            </div>
          ) : null}
        </section>
      ) : (
      <div className="rounded-[2.5rem] border border-cyan-200 bg-[radial-gradient(circle_at_top_left,_rgba(34,211,238,0.18),_transparent_34%),linear-gradient(135deg,_#f0fdfa_0%,_#ffffff_48%,_#ecfeff_100%)] p-6 shadow-sm lg:p-8">
        <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-800">AI-enhanced workflow</p>
              <h2 className="mt-3 max-w-4xl text-3xl font-semibold tracking-tight text-slate-950 lg:text-[2.6rem]">{artifact.title}</h2>
              <p className="mt-3 max-w-3xl text-base leading-7 text-slate-700">{assistSummary}</p>
            </div>

            <div className="flex flex-wrap gap-2 text-xs text-slate-600">
              <span className="rounded-full border border-cyan-200 bg-white/90 px-3 py-1.5">{artifact.metaLine}</span>
              <span className="rounded-full border border-slate-200 bg-white/90 px-3 py-1.5">{artifact.signal}</span>
              <span className="rounded-full border border-slate-200 bg-white/90 px-3 py-1.5">Calendar-first planning</span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard label="Scheduled blocks" value={`${sortedItems.length}`} detail="Everything in one editable plan" />
              <MetricCard label="Focus load" value={`${formatNumber(totalScheduledHours)}h`} detail="Total scheduled work this cycle" />
              <MetricCard label="Conflicts" value={`${totalConflicts}`} detail={totalConflicts > 0 ? "AI can rebalance overlaps" : "No active overlaps detected"} tone={totalConflicts > 0 ? "warning" : "default"} />
              <MetricCard label="Blocked" value={`${blockedCount}`} detail={blockedCount > 0 ? "Resolve before compressing further" : "No blockers dominate the plan"} tone={blockedCount > 0 ? "danger" : "default"} />
            </div>
          </div>

          <div className="rounded-[2rem] border border-slate-200 bg-white/90 p-5 shadow-sm">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">AI workflow</p>
                <h3 className="mt-2 text-xl font-semibold text-slate-950">Simplify the plan into the next best move.</h3>
              </div>
              {entitlement ? (
                <span className={entitlement.locked ? "rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800" : "rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1 text-xs font-medium text-cyan-900"}>
                  {entitlement.remaining === null ? "Unlimited AI assists" : `${entitlement.remaining} assists left`}
                </span>
              ) : null}
            </div>

            <div className="mt-4 grid gap-3">
              <WorkflowActionCard
                title="1. Optimize the week"
                description="Spread work into a cleaner cadence with more realistic sequencing and protected focus time."
                statusLabel="Best first pass"
                loading={assistLoading === "optimize"}
                disabled={assistLoading !== null || Boolean(entitlement?.locked)}
                onClick={() => void runAssist("optimize")}
              />
              <WorkflowActionCard
                title="2. Check for collisions"
                description="Surface overlaps, dependency pressure, and overbooked days before execution gets messy."
                statusLabel={totalConflicts > 0 ? `${totalConflicts} overlaps detected` : "Calendar looks clean"}
                loading={assistLoading === "conflicts"}
                disabled={assistLoading !== null || Boolean(entitlement?.locked)}
                onClick={() => void runAssist("conflicts")}
              />
              <WorkflowActionCard
                title="3. Compress the plan"
                description="Tighten the schedule into fewer delivery days once the sequence already looks healthy."
                statusLabel={blockedCount > 0 ? "Watch blockers first" : "Ready to condense"}
                loading={assistLoading === "compress"}
                disabled={assistLoading !== null || Boolean(entitlement?.locked)}
                onClick={() => void runAssist("compress")}
              />
            </div>

            {entitlement ? <p className={entitlement.locked ? "mt-4 text-sm text-amber-800" : "mt-4 text-sm text-slate-600"}>{entitlement.message}</p> : null}
          </div>
        </div>
      </div>
      )}

      <div className="grid gap-6 2xl:grid-cols-[1.35fr_0.9fr]">
        <div className="space-y-6">
          <div className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Planning board</p>
                <h3 className="mt-2 text-2xl font-semibold text-slate-950">Spread the week before you tune each block.</h3>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Use the month board to move work between days, then refine the selected day in the timeline below.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setVisibleMonth(addMonths(visibleMonth, -1))} className="rounded-full border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Prev month</button>
                <button
                  type="button"
                  onClick={() => {
                    const today = toDateInputValue(new Date());
                    setSelectedDate(today);
                    setSelectedId(sortedItems.find((item) => item.date === today)?.id ?? null);
                    setVisibleMonth(startOfMonth(new Date()));
                  }}
                  className="rounded-full border border-cyan-300 bg-cyan-50 px-4 py-2 text-sm font-medium text-cyan-950 hover:bg-cyan-100"
                >
                  Today
                </button>
                <button type="button" onClick={() => setVisibleMonth(addMonths(visibleMonth, 1))} className="rounded-full border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Next month</button>
              </div>
            </div>

            <div className="mt-5 rounded-[1.75rem] border border-slate-100 bg-slate-50/70 p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <p className="text-lg font-semibold text-slate-950">{formatMonthLabel(visibleMonth)}</p>
                <div className="flex flex-wrap gap-2 text-xs text-slate-500">
                  <span className="rounded-full border border-slate-200 bg-white px-3 py-1">Ready {readyCount}</span>
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-amber-800">Watch {watchCount}</span>
                  <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-rose-800">Blocked {blockedCount}</span>
                </div>
              </div>
              <div className="grid grid-cols-7 gap-2">
                {WEEKDAY_LABELS.map((label) => (
                  <div key={label} className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">{label}</div>
                ))}
                {monthCells.map((day) => {
                  const dayScheduleItems = sortedItems.filter((item) => item.date === day.isoDate);
                  const dayIsVisible = day.date.getMonth() === visibleMonth.getMonth();
                  const dayConflictCount = getConflictCount(dayScheduleItems);
                  const dayIsSelected = day.isoDate === selectedDate;
                  const dayIsToday = day.isoDate === todayIso;
                  return (
                    <button
                      key={day.isoDate}
                      type="button"
                      onClick={() => {
                        setVisibleMonth(startOfMonth(day.date));
                        setSelectedDate(day.isoDate);
                        setSelectedId(dayScheduleItems[0]?.id ?? null);
                      }}
                      onDragOver={(event) => {
                        if (!draggingId) return;
                        event.preventDefault();
                      }}
                      onDrop={(event) => {
                        if (!draggingId) return;
                        event.preventDefault();
                        moveItemToDate(draggingId, day.isoDate);
                        setDraggingId(null);
                      }}
                      className={`${compact ? "min-h-[92px]" : "min-h-[132px]"} ${dayIsVisible
                        ? dayConflictCount > 0
                          ? "rounded-[1.4rem] border border-rose-300 bg-rose-50/50 p-3 text-left hover:border-rose-400"
                          : "rounded-[1.4rem] border border-slate-200 bg-white p-3 text-left hover:border-cyan-300 hover:bg-cyan-50/40"
                        : "rounded-[1.4rem] border border-slate-100 bg-white/60 p-3 text-left text-slate-400"
                      } ${dayIsSelected ? "ring-2 ring-cyan-400" : ""}`}
                      aria-current={dayIsToday ? "date" : undefined}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={dayIsToday
                          ? "flex h-7 w-7 items-center justify-center rounded-full bg-cyan-600 text-sm font-semibold text-white"
                          : "text-sm font-semibold"
                        }>{day.date.getDate()}</span>
                        <div className="flex items-center gap-1">
                          {dayConflictCount > 0 ? <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-rose-700">{dayConflictCount} conflict{dayConflictCount === 1 ? "" : "s"}</span> : null}
                          {dayScheduleItems.length ? <span className="text-[11px] text-slate-500">{dayScheduleItems.length}</span> : null}
                        </div>
                      </div>
                      <div className="mt-3 space-y-1.5">
                        {dayScheduleItems.slice(0, 3).map((item) => (
                          <div key={item.id} draggable onDragStart={() => setDraggingId(item.id)} onDragEnd={() => setDraggingId(null)} className={badgeClassName(item.status)}>
                            {item.start} {item.title}
                          </div>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Day studio</p>
                <h3 className="mt-2 text-2xl font-semibold text-slate-950">{formatAgendaDate(selectedDate)}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{compact ? "Choose a time and add an appointment to this day." : "Choose a time below to add an appointment, or select a block to adjust it."}</p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs text-slate-600">
                <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5">{dayItems.length} blocks</span>
                <span className={selectedDateConflictCount > 0 ? "rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-rose-800" : "rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1.5 text-cyan-900"}>
                  {selectedDateConflictCount > 0 ? `${selectedDateConflictCount} active overlaps` : "No overlaps on this day"}
                </span>
              </div>
            </div>

            <form onSubmit={addAppointment} className="mt-5 rounded-[1.5rem] border border-cyan-200 bg-cyan-50/60 p-4">
              <p className="text-sm font-semibold text-slate-950">Add an appointment</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <label className="block text-xs font-medium text-slate-700 sm:col-span-2 xl:col-span-1">
                  What is it?
                  <input
                    ref={appointmentTitleRef}
                    required
                    value={appointmentTitle}
                    onChange={(event) => setAppointmentTitle(event.target.value)}
                    placeholder="e.g. Project check-in"
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  Date
                  <input
                    required
                    type="date"
                    value={selectedDate}
                    onChange={(event) => {
                      setSelectedDate(event.target.value);
                      setSelectedId(null);
                      const parsed = parseDateInput(event.target.value);
                      if (parsed) setVisibleMonth(startOfMonth(parsed));
                    }}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100"
                  />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs font-medium text-slate-700">
                    Starts
                    <input
                      required
                      type="time"
                      value={appointmentStart}
                      onChange={(event) => setAppointmentStart(event.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    Ends
                    <input
                      required
                      type="time"
                      value={appointmentEnd}
                      onChange={(event) => setAppointmentEnd(event.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100"
                    />
                  </label>
                </div>
                <label className="block text-xs font-medium text-slate-700">
                  Owner (optional)
                  <input
                    value={appointmentOwner}
                    onChange={(event) => setAppointmentOwner(event.target.value)}
                    placeholder={selectedItem?.owner || "Add a name"}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100"
                  />
                </label>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-600">Appointments are added to the selected day. Select one from the calendar to edit it.</p>
                <button type="submit" className="rounded-full bg-slate-950 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-cyan-500 focus:ring-offset-2">
                  Add appointment
                </button>
              </div>
            </form>

            {compact ? null : <div className="mt-5 rounded-[1.75rem] border border-slate-200 bg-slate-50 p-4">
              <div className="relative" style={{ height: `${(TIMELINE_END_HOUR - TIMELINE_START_HOUR) * TIMELINE_HOUR_HEIGHT}px` }}>
                {timelineHours.map((hour, index) => (
                  <div key={hour} className="absolute inset-x-0 border-t border-slate-200" style={{ top: `${index * TIMELINE_HOUR_HEIGHT}px` }}>
                    <span className="-translate-y-1/2 inline-block bg-slate-50 pr-2 text-[11px] font-medium text-slate-500">{formatHourLabel(hour)}</span>
                  </div>
                ))}
                {dayItems.map((item) => {
                  const top = ((toMinutes(item.start) - TIMELINE_START_HOUR * 60) / 60) * TIMELINE_HOUR_HEIGHT;
                  const height = Math.max(36, ((toMinutes(item.end) - toMinutes(item.start)) / 60) * TIMELINE_HOUR_HEIGHT);
                  return (
                    <div
                      key={item.id}
                      className={selectedItem?.id === item.id ? `${timelineClassName(item.status)} ring-2 ring-cyan-300` : timelineClassName(item.status)}
                      style={{ top: `${top}px`, height: `${height}px` }}
                      onMouseDown={(event) => {
                        if ((event.target as HTMLElement).dataset.resizeHandle === "true") return;
                        setSelectedId(item.id);
                        setSelectedDate(item.date);
                        timelineDragRef.current = {
                          kind: "move",
                          itemId: item.id,
                          startY: event.clientY,
                          originStartMinutes: toMinutes(item.start),
                          durationMinutes: toMinutes(item.end) - toMinutes(item.start),
                        };
                      }}
                    >
                      <p className="truncate text-xs font-semibold text-slate-950">{item.title}</p>
                      <p className="mt-1 text-[11px] text-slate-700">{item.start}-{item.end}</p>
                      <p className="mt-1 truncate text-[11px] text-slate-600">{item.owner}</p>
                      <div
                        data-resize-handle="true"
                        className="absolute inset-x-2 bottom-1 h-2 cursor-ns-resize rounded-full bg-white/80"
                        onMouseDown={(event) => {
                          event.stopPropagation();
                          setSelectedId(item.id);
                          setSelectedDate(item.date);
                          timelineDragRef.current = {
                            kind: "resize",
                            itemId: item.id,
                            startY: event.clientY,
                            originEndMinutes: toMinutes(item.end),
                            startMinutes: toMinutes(item.start),
                          };
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
            }
          </div>
        </div>

        <div className="space-y-6">
          <div className={compact ? "hidden" : "rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm"}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">AI guidance</p>
                <h3 className="mt-2 text-xl font-semibold text-slate-950">What the assistant wants to simplify next</h3>
              </div>
              <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-600">{assistInsights.length} signals</span>
            </div>
            <div className="mt-4 space-y-3">
              {assistInsights.map((item, index) => (
                <div key={item} className="rounded-[1.4rem] border border-slate-200 bg-slate-50 px-4 py-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-cyan-800">AI signal {index + 1}</p>
                  <p className="mt-2 text-sm leading-6 text-slate-700">{item}</p>
                </div>
              ))}
            </div>
          </div>

          <div className={compact ? "hidden" : "rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm"}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Agenda rail</p>
                <h3 className="mt-2 text-xl font-semibold text-slate-950">Every block, in sequence</h3>
              </div>
              <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-600">Drag between days</span>
            </div>
            <div className="mt-4 max-h-[30rem] space-y-3 overflow-y-auto pr-1">
              {sortedItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(item.id);
                    setSelectedDate(item.date);
                  }}
                  draggable
                  onDragStart={() => setDraggingId(item.id)}
                  onDragEnd={() => setDraggingId(null)}
                  className={selectedItem?.id === item.id ? "w-full rounded-[1.25rem] border border-cyan-300 bg-cyan-50 px-4 py-4 text-left" : "w-full rounded-[1.25rem] border border-slate-200 bg-slate-50 px-4 py-4 text-left hover:bg-white"}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-950">{item.title}</p>
                      <p className="mt-1 text-xs text-slate-600">{formatAgendaDate(item.date)} • {item.start}-{item.end}</p>
                    </div>
                    <span className="text-xs text-slate-500">{item.owner}</span>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-slate-500">{item.notes || "No notes yet."}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Edit selected item</p>
                <h3 className="mt-2 text-xl font-semibold text-slate-950">Adjust the selected schedule item</h3>
              </div>
              {selectedItem ? (
                <button type="button" onClick={removeSelectedItem} className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100">Delete</button>
              ) : null}
            </div>

            {selectedItem ? (
              <div className="mt-4 space-y-4">
                <label className="block text-sm font-medium text-slate-800">
                  Title
                  <input value={selectedItem.title} onChange={(event) => updateSelectedItem({ title: event.target.value })} className="mt-2 w-full rounded-2xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-900" />
                </label>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium text-slate-800">
                    Date
                    <input type="date" value={selectedItem.date} onChange={(event) => updateSelectedItem({ date: event.target.value })} className="mt-2 w-full rounded-2xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-900" />
                  </label>
                  <label className="block text-sm font-medium text-slate-800">
                    Owner
                    <input value={selectedItem.owner} onChange={(event) => updateSelectedItem({ owner: event.target.value })} className="mt-2 w-full rounded-2xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-900" />
                  </label>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium text-slate-800">
                    Start
                    <input type="time" value={selectedItem.start} onChange={(event) => updateSelectedItem({ start: event.target.value })} className="mt-2 w-full rounded-2xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-900" />
                  </label>
                  <label className="block text-sm font-medium text-slate-800">
                    End
                    <input type="time" value={selectedItem.end} onChange={(event) => updateSelectedItem({ end: event.target.value })} className="mt-2 w-full rounded-2xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-900" />
                  </label>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium text-slate-800">
                    Lane
                    <select value={selectedItem.lane} onChange={(event) => updateSelectedItem({ lane: event.target.value as ScheduleItem["lane"] })} className="mt-2 w-full rounded-2xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-900">
                      <option value="phase">Phase</option>
                      <option value="milestone">Milestone</option>
                      <option value="task">Task</option>
                    </select>
                  </label>
                  <label className="block text-sm font-medium text-slate-800">
                    Status
                    <select value={selectedItem.status} onChange={(event) => updateSelectedItem({ status: event.target.value as ScheduleItem["status"] })} className="mt-2 w-full rounded-2xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-900">
                      <option value="ready">Ready</option>
                      <option value="watch">Watch</option>
                      <option value="blocked">Blocked</option>
                    </select>
                  </label>
                </div>
                <label className="block text-sm font-medium text-slate-800">
                  Notes
                  <textarea value={selectedItem.notes} onChange={(event) => updateSelectedItem({ notes: event.target.value })} className="mt-2 min-h-[140px] w-full rounded-2xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-900" />
                </label>
              </div>
            ) : (
              <p className="mt-4 text-sm leading-6 text-slate-600">Create or select a block to edit the schedule.</p>
            )}
          </div>
        </div>
      </div>

      {compact ? null : <div className="sticky bottom-4 z-20">
        <div className="rounded-[1.75rem] border border-slate-200 bg-white/95 p-4 shadow-[0_18px_40px_rgba(15,23,42,0.12)] backdrop-blur">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Workflow dock</p>
              <p className="mt-1 text-sm text-slate-700">{selectedItem ? `Selected: ${selectedItem.title} on ${formatAgendaDate(selectedItem.date)} at ${selectedItem.start}-${selectedItem.end}` : "Pick a block or create one to continue planning."}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={focusAppointmentForm} className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50">Add appointment</button>
              <button type="button" onClick={() => void runAssist("optimize")} disabled={assistLoading !== null || Boolean(entitlement?.locked)} className="rounded-full border border-cyan-300 bg-cyan-50 px-4 py-2 text-sm font-medium text-cyan-950 hover:bg-cyan-100 disabled:opacity-60">{assistLoading === "optimize" ? "Optimizing..." : "Optimize"}</button>
              <button type="button" onClick={downloadCalendar} className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50">Export .ics</button>
              <button type="button" onClick={downloadReport} className="rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800">Export report</button>
            </div>
          </div>
        </div>
      </div>}
    </div>
  );
}

function MetricCard({
  label,
  value,
  detail,
  tone = "default",
}: {
  label: string;
  value: string;
  detail: string;
  tone?: "default" | "warning" | "danger";
}) {
  const className = tone === "danger"
    ? "rounded-[1.5rem] border border-rose-200 bg-rose-50 px-4 py-4"
    : tone === "warning"
      ? "rounded-[1.5rem] border border-amber-200 bg-amber-50 px-4 py-4"
      : "rounded-[1.5rem] border border-slate-200 bg-white px-4 py-4";

  return (
    <div className={className}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-slate-950">{value}</p>
      <p className="mt-1 text-sm leading-6 text-slate-600">{detail}</p>
    </div>
  );
}

function WorkflowActionCard({
  title,
  description,
  statusLabel,
  loading,
  disabled,
  onClick,
}: {
  title: string;
  description: string;
  statusLabel: string;
  loading: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="w-full rounded-[1.4rem] border border-slate-200 bg-slate-50 px-4 py-4 text-left transition hover:border-cyan-300 hover:bg-cyan-50 disabled:opacity-60"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-slate-950">{loading ? "Working..." : title}</p>
          <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
        </div>
        <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-medium text-slate-600">{statusLabel}</span>
      </div>
    </button>
  );
}

async function safeJson(response: Response): Promise<unknown | null> {
  try {
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

function buildScheduleItems(artifact: ExecutionArtifact) {
  const now = new Date();
  const anchor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const base = addDays(anchor, 1 - anchor.getDay());

  const phaseItems = (artifact.phases.length ? artifact.phases : fallbackPhases(artifact)).map((phase, index) => {
    const date = addDays(base, index * 2);
    return {
      id: `phase-${index}`,
      title: phase.title,
      date: toDateInputValue(date),
      start: index === 0 ? "09:00" : index === 1 ? "11:00" : index === 2 ? "13:00" : "15:00",
      end: index === 0 ? "10:00" : index === 1 ? "12:00" : index === 2 ? "14:30" : "16:00",
      owner: phase.owner,
      lane: "phase" as const,
      notes: phase.blockers.length ? `Blockers: ${phase.blockers.join(", ")}` : phase.window,
      status: phase.status,
    } satisfies ScheduleItem;
  });

  const milestoneItems = artifact.milestones.map((milestone, index) => {
    const date = addDays(base, index * 3 + 1);
    return {
      id: `milestone-${index}`,
      title: milestone,
      date: toDateInputValue(date),
      start: "16:00",
      end: "16:45",
      owner: phaseItems[index]?.owner || "Team",
      lane: "milestone" as const,
      notes: artifact.feed[index]?.body || artifact.summary,
      status: "watch" as const,
    } satisfies ScheduleItem;
  });

  const taskItems = artifact.criticalPath.map((task, index) => {
    const date = addDays(base, index * 2);
    return {
      id: `task-${index}`,
      title: task,
      date: toDateInputValue(date),
      start: "08:00",
      end: "08:45",
      owner: phaseItems[index]?.owner || "Owner",
      lane: "task" as const,
      notes: artifact.feed[index]?.body || artifact.signal,
      status: index === 1 && /block/i.test(task) ? ("blocked" as const) : ("ready" as const),
    } satisfies ScheduleItem;
  });

  return [...taskItems, ...phaseItems, ...milestoneItems];
}

function fallbackPhases(artifact: ExecutionArtifact): ExecutionPhase[] {
  return [
    { title: "Discovery", owner: "Product", window: "Phase 1", status: "ready", blockers: [] },
    { title: "Design", owner: "Design", window: "Phase 2", status: "watch", blockers: [] },
    { title: "Implementation", owner: "Engineering", window: "Phase 3", status: "watch", blockers: [] },
    { title: "Launch", owner: "Operations", window: artifact.metaLine, status: "watch", blockers: [] },
  ];
}

function buildMonthCells(visibleMonth: Date) {
  const start = startOfWeek(startOfMonth(visibleMonth));
  return Array.from({ length: 42 }, (_, index) => {
    const date = addDays(start, index);
    return { date, isoDate: toDateInputValue(date) };
  });
}

function buildIcsFile(items: ScheduleItem[], artifact: ExecutionArtifact) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Mate-E//Workspace Plan Calendar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const item of items) {
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${item.id}@mate-e`);
    lines.push(`DTSTAMP:${formatIcsTimestamp(new Date())}`);
    lines.push(`DTSTART:${formatIcsDateTime(item.date, item.start)}`);
    lines.push(`DTEND:${formatIcsDateTime(item.date, item.end)}`);
    lines.push(`SUMMARY:${escapeIcs(item.title)}`);
    lines.push(`DESCRIPTION:${escapeIcs([item.notes, `Owner: ${item.owner}`, `Lane: ${item.lane}`].filter(Boolean).join("\\n"))}`);
    lines.push(`CATEGORIES:${item.lane.toUpperCase()}`);
    lines.push("END:VEVENT");
  }
  lines.push(`X-WR-CALNAME:${escapeIcs(artifact.title)}`);
  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

function buildScheduleReport(items: ScheduleItem[], artifact: ExecutionArtifact, summary: string, insights: string[]) {
  const lines = [`# ${artifact.title}`, "", summary, "", `Meta: ${artifact.metaLine}`, `Signal: ${artifact.signal}`, "", "## Calendar Schedule", ""];
  for (const item of items) {
    lines.push(`### ${item.title}`);
    lines.push(`- Date: ${item.date}`);
    lines.push(`- Time: ${item.start}-${item.end}`);
    lines.push(`- Owner: ${item.owner}`);
    lines.push(`- Lane: ${item.lane}`);
    lines.push(`- Status: ${item.status}`);
    if (item.notes.trim()) lines.push(`- Notes: ${item.notes.trim()}`);
    lines.push("");
  }
  lines.push("## AI Insights", "");
  for (const item of insights) lines.push(`- ${item}`);
  lines.push("", "## Milestones", "");
  for (const item of artifact.milestones) lines.push(`- ${item}`);
  return lines.join("\n");
}

function downloadTextFile(fileName: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

function toDateInputValue(date: Date) {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateInput(value: string | undefined) {
  if (!value) return null;
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function addDays(date: Date, count: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + count);
  return next;
}

function addMonths(date: Date, count: number) {
  const next = new Date(date);
  next.setMonth(next.getMonth() + count);
  return startOfMonth(next);
}

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function startOfWeek(date: Date) {
  return addDays(date, -date.getDay());
}

function formatMonthLabel(date: Date) {
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(date);
}

function formatAgendaDate(value: string) {
  const parsed = parseDateInput(value);
  if (!parsed) return value;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", weekday: "short" }).format(parsed);
}

function formatHourLabel(hour: number) {
  const suffix = hour >= 12 ? "PM" : "AM";
  const normalized = hour % 12 === 0 ? 12 : hour % 12;
  return `${normalized} ${suffix}`;
}

function formatIcsDateTime(dateValue: string, timeValue: string) {
  const safeTime = timeValue || "09:00";
  const date = new Date(`${dateValue}T${safeTime}:00`);
  return formatIcsTimestamp(date);
}

function formatIcsTimestamp(date: Date) {
  const year = date.getUTCFullYear();
  const month = `${date.getUTCMonth() + 1}`.padStart(2, "0");
  const day = `${date.getUTCDate()}`.padStart(2, "0");
  const hours = `${date.getUTCHours()}`.padStart(2, "0");
  const minutes = `${date.getUTCMinutes()}`.padStart(2, "0");
  const seconds = `${date.getUTCSeconds()}`.padStart(2, "0");
  return `${year}${month}${day}T${hours}${minutes}${seconds}Z`;
}

function toMinutes(value: string) {
  const [hours, minutes] = value.split(":").map((part) => Number(part));
  return hours * 60 + minutes;
}

function toTimeString(totalMinutes: number) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${`${hours}`.padStart(2, "0")}:${`${minutes}`.padStart(2, "0")}`;
}

function clampMinutes(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function escapeIcs(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}

function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "workspace-schedule";
}

function getSeededScheduleItems(artifact: ExecutionArtifact) {
  const stored = readWorkspaceContext().planSchedule;
  if (stored?.title === slugify(artifact.title || "workspace-schedule") && stored.items.length) {
    return stored.items;
  }
  return buildScheduleItems(artifact);
}

function badgeClassName(status: ScheduleItem["status"]) {
  if (status === "blocked") return "truncate rounded-full bg-rose-100 px-2 py-1 text-[11px] font-medium text-rose-800 cursor-grab";
  if (status === "watch") return "truncate rounded-full bg-amber-100 px-2 py-1 text-[11px] font-medium text-amber-800 cursor-grab";
  return "truncate rounded-full bg-cyan-100 px-2 py-1 text-[11px] font-medium text-cyan-900 cursor-grab";
}

function timelineClassName(status: ScheduleItem["status"]) {
  if (status === "blocked") return "absolute inset-x-2 rounded-xl border border-rose-200 bg-rose-100 px-3 py-2 shadow-sm cursor-grab";
  if (status === "watch") return "absolute inset-x-2 rounded-xl border border-amber-200 bg-amber-100 px-3 py-2 shadow-sm cursor-grab";
  return "absolute inset-x-2 rounded-xl border border-cyan-200 bg-cyan-100 px-3 py-2 shadow-sm cursor-grab";
}

function getConflictCount(items: ScheduleItem[]) {
  const sorted = [...items].sort((left, right) => toMinutes(left.start) - toMinutes(right.start));
  let conflicts = 0;
  for (let index = 1; index < sorted.length; index += 1) {
    if (toMinutes(sorted[index - 1].end) > toMinutes(sorted[index].start)) {
      conflicts += 1;
    }
  }
  return conflicts;
}

function formatNumber(value: number) {
  return Number.isInteger(value) ? `${value}` : value.toFixed(1);
}
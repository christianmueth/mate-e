"use client";

import { FormEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import Skeleton from "@/components/Skeleton";
import { LogoMark } from "@/components/AnimatedLogo";
import SectionIcon from "@/components/SectionIcon";
import CalendarPlanningAssistant, { type ScheduleDraft, type SchedulePrefill } from "@/components/CalendarPlanningAssistant";
import TimeGrid from "@/components/calendar/TimeGrid";
import GoogleCalendarPanel from "@/components/calendar/GoogleCalendarPanel";
import ConflictNotice, { type ConflictReport } from "@/components/calendar/ConflictNotice";
import { describeGoalProgress, goalProgress, type GoalEvent } from "@/lib/goalProgress";
import {
  addDays,
  colorFor,
  expandOccurrences,
  formatDuration,
  formatTime,
  fromDateKey,
  getDatesForView,
  minutesBetween,
  moveAnchor,
  startOfDay,
  toDateInput,
  toLocalIso,
  toTimeInput,
  viewLabel,
  type CalendarEvent,
  type CalendarProject,
  type CalendarTask,
  type CalendarView,
  type Occurrence,
  type Recurrence,
} from "@/components/calendar/calendarUtils";

type EventForm = {
  title: string;
  description: string;
  date: string;
  start: string;
  end: string;
  recurrence: Recurrence;
  recurrenceUntil: string;
  reminderMinutes: string;
  taskId: string;
  newTaskTitle: string;
};

const emptyForm = (date = toDateInput(new Date()), start = "09:00", end = "10:00"): EventForm => ({
  title: "",
  description: "",
  date,
  start,
  end,
  recurrence: "NONE",
  recurrenceUntil: "",
  reminderMinutes: "15",
  taskId: "",
  newTaskTitle: "",
});

function plusOneHour(time: string) {
  const [h, m] = time.split(":").map(Number);
  return `${String(Math.min(23, h + 1)).padStart(2, "0")}:${String(h + 1 > 23 ? 59 : m).padStart(2, "0")}`;
}

export default function WorkspaceCalendarFoundation({
  focusTaskId = "",
  renderPlanner,
  onScheduleFocus,
  schedulePrefill = null,
  onScheduleDraftChange,
}: {
  focusTaskId?: string;
  /** Puts the scheduling assistant in a planning card above the calendar (the Plan page's tabs). */
  renderPlanner?: (scheduleAssistant: ReactNode) => ReactNode;
  /** Called when something asks for the scheduling assistant, e.g. a goal's "Schedule with Mate-E". */
  onScheduleFocus?: () => void;
  /** Fills the scheduling form from outside, e.g. with the goal from "Build a plan". */
  schedulePrefill?: SchedulePrefill | null;
  onScheduleDraftChange?: (draft: ScheduleDraft) => void;
} = {}) {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [tasks, setTasks] = useState<CalendarTask[]>([]);
  const [projects, setProjects] = useState<CalendarProject[]>([]);
  const [project, setProject] = useState<CalendarProject | null>(null);
  const [scope, setScope] = useState<"all" | "project">("all");
  const [taskFilter, setTaskFilter] = useState<string | null>(null);
  const [view, setView] = useState<CalendarView>("week");
  const [anchorDate, setAnchorDate] = useState(() => startOfDay(new Date()));
  const [dialog, setDialog] = useState<null | { eventId: string | null; when?: { date: string; start: Date } | null }>(null);
  const [form, setForm] = useState<EventForm>(emptyForm());
  const [conflict, setConflict] = useState<ConflictReport | null>(null);
  const [draggedEvent, setDraggedEvent] = useState<CalendarEvent | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [prefill, setPrefill] = useState<SchedulePrefill | null>(null);
  const assistantRef = useRef<HTMLElement>(null);
  const plannerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (schedulePrefill) setPrefill(schedulePrefill);
  }, [schedulePrefill]);

  const loadCalendar = useCallback(async () => {
    try {
      const response = await fetch("/api/calendar/events", { cache: "no-store" });
      const data = await response.json() as { ok?: boolean; project?: CalendarProject; projects?: CalendarProject[]; events?: CalendarEvent[]; tasks?: CalendarTask[]; error?: string };
      if (!response.ok || !data.ok) throw new Error(data.error || "Unable to load your calendar.");
      setEvents(data.events || []);
      setTasks(data.tasks || []);
      setProjects(data.projects || []);
      setProject(data.project || null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to load your calendar.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCalendar();
  }, [loadCalendar]);

  const visibleEvents = useMemo(() => events.filter((event) => {
    if (taskFilter) return event.taskId === taskFilter;
    return scope === "all" || event.projectId === project?.id;
  }), [events, project?.id, scope, taskFilter]);

  const displayedDates = useMemo(() => getDatesForView(anchorDate, view), [anchorDate, view]);
  const occurrences = useMemo(() => expandOccurrences(visibleEvents, displayedDates), [visibleEvents, displayedDates]);
  const projectTitle = useCallback((id: string) => projects.find((item) => item.id === id)?.title ?? "Project", [projects]);
  const editingEvent = dialog?.eventId ? events.find((event) => event.id === dialog.eventId) ?? null : null;
  const editingOtherProject = Boolean(editingEvent && project && editingEvent.projectId !== project.id);
  const filteredTask = taskFilter ? tasks.find((task) => task.id === taskFilter) ?? null : null;

  // Conflicts against every event (all projects), for warnings on edited suggestions.
  const findConflicts = useCallback((start: Date, end: Date) => {
    const days = [startOfDay(start)];
    if (toDateInput(end) !== toDateInput(start)) days.push(startOfDay(end));
    return expandOccurrences(events, days)
      .filter((occurrence) => occurrence.start < end && occurrence.end > start)
      .map((occurrence) => occurrence.event.title);
  }, [events]);

  function openDay(dateKey: string) {
    setAnchorDate(fromDateKey(dateKey));
    setView("day");
  }

  function openNewEvent(date: string, start = "09:00", preset: Partial<EventForm> = {}) {
    setForm({ ...emptyForm(date, start, plusOneHour(start)), ...preset });
    setConflict(null);
    setDialog({ eventId: null });
  }

  function openEvent(event: CalendarEvent, occurrence?: Occurrence) {
    const start = new Date(event.startsAt);
    const end = new Date(event.endsAt);
    setForm({
      title: event.title,
      description: event.description || "",
      date: toDateInput(occurrence && event.recurrence === "NONE" ? occurrence.start : start),
      start: toTimeInput(start),
      end: toTimeInput(end),
      recurrence: event.recurrence,
      recurrenceUntil: event.recurrenceUntil ? toDateInput(new Date(event.recurrenceUntil)) : "",
      reminderMinutes: event.reminderMinutes ? String(event.reminderMinutes) : "",
      taskId: event.taskId || "",
      newTaskTitle: "",
    });
    // The occurrence this dialog is about, for checking it off (a one-off event has one).
    const when = occurrence ? { date: occurrence.dateKey, start: occurrence.start } : event.recurrence === "NONE" ? { date: toDateInput(start), start } : null;
    setConflict(null);
    setDialog({ eventId: event.id, when });
  }

  async function setOutcome(event: CalendarEvent, date: string, outcome: "done" | "missed" | null) {
    const previous = event.outcomes ?? {};
    const next = { ...previous };
    if (outcome) next[date] = outcome;
    else delete next[date];
    setEvents((current) => current.map((item) => (item.id === event.id ? { ...item, outcomes: next } : item)));
    try {
      const response = await fetch(`/api/calendar/events/${event.id}/outcome`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, outcome }),
      });
      const data = await response.json().catch(() => null) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't save that.");
      if (outcome) toast.success(outcome === "done" ? "Event done. It counts toward the goal." : "Marked as missed.");
    } catch (error) {
      setEvents((current) => current.map((item) => (item.id === event.id ? { ...item, outcomes: previous } : item)));
      toast.error(error instanceof Error ? error.message : "Couldn't save that.");
    }
  }

  async function submitEvent(submit: FormEvent<HTMLFormElement>) {
    submit.preventDefault();
    await saveEvent(form);
  }

  /** Save the dialog's event. An overlap comes back as a conflict with two free alternatives. */
  async function saveEvent(form: EventForm, allowConflict = false) {
    setSaving(true);
    setConflict(null);
    try {
      let taskId = form.taskId || null;
      if (form.newTaskTitle.trim() && !editingOtherProject) {
        const taskResponse = await fetch("/api/calendar/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: form.newTaskTitle, dueAt: toLocalIso(form.date, form.end) }),
        });
        const taskData = await taskResponse.json() as { ok?: boolean; task?: CalendarTask; error?: string };
        if (!taskResponse.ok || !taskData.ok || !taskData.task) throw new Error(taskData.error || "Unable to add the goal.");
        taskId = taskData.task.id;
        // Retrying after a conflict must not add the goal twice.
        setForm((current) => ({ ...current, taskId: taskData.task!.id, newTaskTitle: "" }));
      }
      // An event that ends after midnight ends on the next day.
      const endDate = form.end <= form.start ? toDateInput(addDays(fromDateKey(form.date), 1)) : form.date;
      const payload = {
        title: form.title,
        description: form.description,
        startsAt: toLocalIso(form.date, form.start),
        endsAt: toLocalIso(endDate, form.end),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        recurrence: form.recurrence,
        recurrenceUntil: form.recurrenceUntil ? toLocalIso(form.recurrenceUntil, "23:59") : null,
        reminderMinutes: form.reminderMinutes || null,
        taskId,
        allowConflict,
      };
      const response = await fetch(dialog?.eventId ? `/api/calendar/events/${dialog.eventId}` : "/api/calendar/events", {
        method: dialog?.eventId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json() as { ok?: boolean; error?: string; conflict?: ConflictReport };
      if (response.status === 409 && data.conflict) {
        setConflict(data.conflict);
        return;
      }
      if (!response.ok || !data.ok) throw new Error(data.error || "Unable to save the event.");
      await loadCalendar();
      toast.success(dialog?.eventId ? "Event updated." : "Event added.");
      setDialog(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save the event.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteEvent() {
    if (!dialog?.eventId) return;
    setSaving(true);
    try {
      const response = await fetch(`/api/calendar/events/${dialog.eventId}`, { method: "DELETE" });
      const data = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) throw new Error(data.error || "Unable to delete the event.");
      setEvents((current) => current.filter((event) => event.id !== dialog.eventId));
      setDialog(null);
      toast.success("Event deleted.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to delete the event.");
    } finally {
      setSaving(false);
    }
  }

  async function moveEventToDay(event: CalendarEvent, nextDate: string) {
    const start = new Date(event.startsAt);
    const duration = new Date(event.endsAt).getTime() - start.getTime();
    const startsAt = new Date(`${nextDate}T${toTimeInput(start)}:00`);
    try {
      const response = await fetch(`/api/calendar/events/${event.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: event.title,
          description: event.description,
          startsAt: startsAt.toISOString(),
          endsAt: new Date(startsAt.getTime() + duration).toISOString(),
          timezone: event.timezone,
          recurrence: event.recurrence,
          recurrenceUntil: event.recurrenceUntil,
          reminderMinutes: event.reminderMinutes,
          taskId: event.taskId,
        }),
      });
      const data = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) throw new Error(data.error || "Unable to move the event.");
      await loadCalendar();
      toast.success("Event moved.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to move the event.");
    }
  }

  function scheduleTask(task: CalendarTask) {
    const due = task.dueAt ? new Date(task.dueAt) : addDays(new Date(), 7);
    const deadline = due < new Date() ? addDays(new Date(), 1) : due;
    setPrefill({
      title: task.title,
      taskId: task.id,
      hours: task.estimateMinutes ? Math.max(0.5, Math.round((task.estimateMinutes / 60) * 2) / 2) : 1,
      deadline: toDateInput(deadline),
      // A real due time carries over; a made-up deadline gets the default.
      deadlineTime: task.dueAt && due >= new Date() ? `${String(due.getHours()).padStart(2, "0")}:${String(due.getMinutes()).padStart(2, "0")}` : "17:00",
      nonce: Date.now(),
    });
    onScheduleFocus?.();
    // Scroll to the top of the planning card (heading and tabs included), after the tab switch renders.
    window.setTimeout(() => (plannerRef.current ?? assistantRef.current)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  // Arriving from a task's Plan link: open that task ready to schedule, once.
  const focusHandled = useRef(false);
  useEffect(() => {
    if (loading || !focusTaskId || focusHandled.current) return;
    focusHandled.current = true;
    const url = new URL(window.location.href);
    url.searchParams.delete("task");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    const task = tasks.find((item) => item.id === focusTaskId);
    if (task) scheduleTask(task);
    else toast.error("That goal isn't in this project anymore.");
  }, [loading, focusTaskId, tasks]);

  const todayKey = toDateInput(new Date());
  const openTasks = tasks.filter((task) => task.status !== "DONE" && !task.parentId);
  const dayOccurrences = view === "day" ? occurrences : [];
  const scheduleAssistant = (
    <CalendarPlanningAssistant
      ref={assistantRef}
      tasks={openTasks}
      onApplied={loadCalendar}
      findConflicts={findConflicts}
      prefill={prefill}
      embedded={Boolean(renderPlanner)}
      onDraftChange={onScheduleDraftChange}
    />
  );

  return (
    <div className="space-y-5">
      {renderPlanner ? (
        // scroll-mt clears the sticky site header (64px) with some room to spare.
        <div ref={plannerRef} className="scroll-mt-24">{renderPlanner(scheduleAssistant)}</div>
      ) : null}

      <section className="ai-card rounded-[2rem] border border-slate-200 bg-white p-4 shadow-sm md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setAnchorDate(moveAnchor(anchorDate, view, -1))} aria-label="Previous" className={iconButton}>‹</button>
            <button type="button" onClick={() => setAnchorDate(startOfDay(new Date()))} className={secondaryButtonClass}>Today</button>
            <button type="button" onClick={() => setAnchorDate(moveAnchor(anchorDate, view, 1))} aria-label="Next" className={iconButton}>›</button>
            <h2 className="ml-2 text-lg font-semibold text-slate-950">{viewLabel(anchorDate, view)}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-full border border-slate-200 bg-slate-50 p-0.5" role="group" aria-label="View">
              {(["day", "week", "month"] as CalendarView[]).map((option) => (
                <button key={option} type="button" onClick={() => setView(option)} aria-pressed={view === option} className={view === option ? segmentActive : segment}>
                  {option[0].toUpperCase() + option.slice(1)}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => openNewEvent(view === "day" ? toDateInput(anchorDate) : todayKey)} className="rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800">+ Event</button>
          </div>
        </div>

        <GoogleCalendarPanel onChanged={loadCalendar} />

        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <div className="flex rounded-full border border-slate-200 bg-slate-50 p-0.5" role="group" aria-label="Which events">
            <button type="button" onClick={() => { setScope("all"); setTaskFilter(null); }} aria-pressed={scope === "all" && !taskFilter} className={scope === "all" && !taskFilter ? segmentActive : segment}>All projects</button>
            <button type="button" onClick={() => { setScope("project"); setTaskFilter(null); }} aria-pressed={scope === "project" && !taskFilter} className={scope === "project" && !taskFilter ? segmentActive : segment}>{project ? `Only ${project.title}` : "This project"}</button>
          </div>
          {filteredTask ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-cyan-300 bg-cyan-50 py-1 pl-3 pr-1 text-xs font-medium text-cyan-900">
              Goal: {filteredTask.title}
              <button type="button" onClick={() => setTaskFilter(null)} aria-label="Clear goal filter" className="rounded-full px-1.5 hover:bg-cyan-100">×</button>
            </span>
          ) : null}
          {scope === "all" && !taskFilter && projects.length > 1 ? (
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
              {projects.map((item) => (
                <span key={item.id} className="inline-flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-full ${colorFor(item.id, projects).dot}`} />{item.title}</span>
              ))}
            </div>
          ) : null}
          <button type="button" onClick={() => exportCalendar(visibleEvents)} className="ml-auto text-xs font-medium text-slate-500 hover:text-slate-900">Export .ics</button>
        </div>

        {loading ? <Skeleton label="Loading calendar…" rows={6} className="mt-5" rowClassName="h-14" /> : view === "month" ? (
          <div className="mt-4">
            <div className="grid grid-cols-7 gap-1 pb-1 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {displayedDates.slice(0, 7).map((date) => <span key={date.getDay()}>{new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(date)}</span>)}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {displayedDates.map((date) => {
                const dateKey = toDateInput(date);
                const isToday = dateKey === todayKey;
                const inMonth = date.getMonth() === anchorDate.getMonth();
                const dayItems = occurrences.filter((occurrence) => occurrence.dateKey === dateKey);
                return (
                  <div
                    key={dateKey}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => { event.preventDefault(); if (draggedEvent) void moveEventToDay(draggedEvent, dateKey); setDraggedEvent(null); }}
                    className={`group flex min-h-28 flex-col rounded-xl border p-1.5 ${isToday ? "border-cyan-500 bg-cyan-50 ring-2 ring-cyan-400/50" : inMonth ? "border-slate-200 bg-white" : "border-slate-100 bg-slate-50 text-slate-400"}`}
                  >
                    <div className="flex items-center justify-between">
                      <button type="button" onClick={() => openDay(dateKey)} title="Open this day" className={`rounded-full px-1.5 text-xs font-semibold hover:bg-cyan-100 ${isToday ? "bg-cyan-600 text-white hover:bg-cyan-700" : ""}`}>{date.getDate()}</button>
                      <button type="button" onClick={() => openNewEvent(dateKey)} aria-label={`Add event on ${dateKey}`} className="rounded-full px-1.5 text-xs text-slate-400 opacity-0 hover:bg-slate-100 hover:text-slate-700 group-hover:opacity-100 focus:opacity-100">+</button>
                    </div>
                    <div className="mt-1 space-y-0.5">
                      {dayItems.slice(0, 3).map((occurrence) => (
                        <button
                          key={occurrence.key}
                          type="button"
                          draggable={!occurrence.event.allDay}
                          onDragStart={() => setDraggedEvent(occurrence.event)}
                          onDragEnd={() => setDraggedEvent(null)}
                          onClick={() => openEvent(occurrence.event, occurrence)}
                          className={`block w-full truncate rounded-md border px-1.5 py-0.5 text-left text-[11px] ${colorFor(occurrence.event.projectId, projects).block}`}
                        >
                          {occurrence.event.allDay ? null : <span className="font-medium">{formatTime(occurrence.start)} </span>}{occurrence.event.title}
                        </button>
                      ))}
                      {dayItems.length > 3 ? (
                        <button type="button" onClick={() => openDay(dateKey)} className="block w-full rounded-md px-1.5 text-left text-[11px] font-medium text-cyan-800 hover:bg-cyan-50">
                          +{dayItems.length - 3} more · see the day
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : view === "week" ? (
          <div className="mt-4">
            <TimeGrid
              dates={displayedDates}
              occurrences={occurrences}
              projects={projects}
              highlightTaskId={null}
              onSelect={(occurrence) => openEvent(occurrence.event, occurrence)}
              onCreate={(dateKey, time) => openNewEvent(dateKey, time)}
              onOpenDay={openDay}
            />
          </div>
        ) : (
          <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <TimeGrid
              dates={displayedDates}
              occurrences={occurrences}
              projects={projects}
              onSelect={(occurrence) => openEvent(occurrence.event, occurrence)}
              onCreate={(dateKey, time) => openNewEvent(dateKey, time)}
            />
            <DayAgenda
              occurrences={dayOccurrences}
              projects={projects}
              projectTitle={projectTitle}
              onSelect={(occurrence) => openEvent(occurrence.event, occurrence)}
              onAdd={() => openNewEvent(toDateInput(anchorDate))}
            />
          </div>
        )}
      </section>

      <ProjectTasksPanel
        project={project}
        tasks={openTasks}
        events={events}
        activeFilter={taskFilter}
        onSchedule={scheduleTask}
        onAddEvent={(task) => openNewEvent(view === "day" ? toDateInput(anchorDate) : todayKey, "09:00", { title: task.title, taskId: task.id })}
        onShowEvents={(task) => { setTaskFilter((current) => (current === task.id ? null : task.id)); if (view === "day") setView("week"); }}
        onOpenOccurrence={(event) => { setAnchorDate(startOfDay(new Date(event.startsAt))); setView("day"); }}
      />

      {renderPlanner ? null : scheduleAssistant}

      {dialog ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" onClick={() => setDialog(null)}>
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-[1.75rem] bg-white p-5 shadow-2xl sm:rounded-[1.75rem]" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">{editingEvent ? "Edit event" : "New event"}</p>
                {editingEvent ? (
                  <p className="mt-1 inline-flex items-center gap-1.5 text-sm text-slate-600">
                    <span className={`h-2.5 w-2.5 rounded-full ${colorFor(editingEvent.projectId, projects).dot}`} />
                    {projectTitle(editingEvent.projectId)}
                  </p>
                ) : project ? <p className="mt-1 text-sm text-slate-600">Adds to {project.title}</p> : null}
              </div>
              <button type="button" onClick={() => setDialog(null)} aria-label="Close" className={iconButton}>×</button>
            </div>
            {editingEvent?.externalSource ? (
              <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">
                <span>{editingEvent.externalSource === "google" ? "From your Google Calendar. Changes here update Google too." : "Also on your Google Calendar. Changes here update Google too."}</span>
                {editingEvent.externalUrl ? <a href={editingEvent.externalUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-cyan-800 underline-offset-2 hover:underline">Open in Google Calendar</a> : null}
              </p>
            ) : null}
            {editingEvent?.taskId && dialog.when && dialog.when.start <= new Date() ? (
              <EventCheck
                goalTitle={editingEvent.task?.title ?? "this goal"}
                outcome={editingEvent.outcomes?.[dialog.when.date] ?? null}
                onChange={(outcome) => void setOutcome(editingEvent, dialog.when!.date, outcome)}
              />
            ) : null}
            {editingEvent?.allDay ? (
              <div className="mt-4 grid gap-3">
                <p className="text-lg font-semibold text-slate-950">{editingEvent.title}</p>
                <p className="text-sm text-slate-600">
                  All day · {new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date(editingEvent.startsAt))}
                  {addDays(startOfDay(new Date(editingEvent.startsAt)), 1) < new Date(editingEvent.endsAt)
                    ? ` – ${new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(addDays(new Date(editingEvent.endsAt), -1))}`
                    : ""}
                </p>
                {editingEvent.description ? <p className="whitespace-pre-wrap text-sm text-slate-700">{editingEvent.description}</p> : null}
                <p className="text-xs text-slate-500">All-day events are changed in Google Calendar. They don&rsquo;t count as busy time when Mate-E plans.</p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button type="button" onClick={() => setDialog(null)} className={secondaryButtonClass}>Close</button>
                  <button type="button" onClick={() => void deleteEvent()} disabled={saving} className="ml-auto rounded-full border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-60">Delete</button>
                </div>
              </div>
            ) : (
            <form onSubmit={submitEvent} className="mt-4 grid gap-3">
              <label className="text-sm font-medium text-slate-800">Title<input required autoFocus value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} className={inputClass} /></label>
              <div className="grid grid-cols-3 gap-3">
                <label className="text-sm font-medium text-slate-800">Date<input required type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} className={inputClass} /></label>
                <label className="text-sm font-medium text-slate-800">Start<input required type="time" value={form.start} onChange={(event) => setForm({ ...form, start: event.target.value })} className={inputClass} /></label>
                <label className="text-sm font-medium text-slate-800">End<input required type="time" value={form.end} onChange={(event) => setForm({ ...form, end: event.target.value })} className={inputClass} /></label>
              </div>
              {editingOtherProject ? (
                <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">
                  {editingEvent?.task ? <>For the goal <span className="font-medium text-slate-900">{editingEvent.task.title}</span>. </> : null}
                  This event belongs to {projectTitle(editingEvent!.projectId)}. Switch to that project to link a different goal.
                </p>
              ) : (
                <>
                  <label className="text-sm font-medium text-slate-800">For goal<select value={form.taskId} onChange={(event) => setForm({ ...form, taskId: event.target.value, newTaskTitle: "" })} className={inputClass}><option value="">No goal</option>{tasks.filter((task) => task.status !== "DONE" || task.id === form.taskId).map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}</select></label>
                  {!form.taskId ? <label className="text-sm font-medium text-slate-800">Or add a new goal for it<input value={form.newTaskTitle} onChange={(event) => setForm({ ...form, newTaskTitle: event.target.value })} placeholder="e.g. Win the Acme contract" className={inputClass} /></label> : null}
                </>
              )}
              <details className="rounded-xl border border-slate-200 px-3 py-2">
                <summary className="cursor-pointer text-sm font-medium text-slate-800">Repeat, reminder and notes</summary>
                <div className="mt-3 grid gap-3">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className={`text-sm font-medium text-slate-800 ${editingEvent?.externalSource === "google" ? "hidden" : ""}`}>Repeats<select value={form.recurrence} onChange={(event) => setForm({ ...form, recurrence: event.target.value as Recurrence })} className={inputClass}><option value="NONE">Does not repeat</option><option value="DAILY">Daily</option><option value="WEEKLY">Weekly</option><option value="MONTHLY">Monthly</option></select></label>
                    <label className={`text-sm font-medium text-slate-800 ${editingEvent?.externalSource === "google" ? "hidden" : ""}`}>Until<input disabled={form.recurrence === "NONE"} type="date" value={form.recurrenceUntil} onChange={(event) => setForm({ ...form, recurrenceUntil: event.target.value })} className={inputClass} /></label>
                    <label className="text-sm font-medium text-slate-800">Email reminder<select value={form.reminderMinutes} onChange={(event) => setForm({ ...form, reminderMinutes: event.target.value })} className={inputClass}><option value="">None</option><option value="5">5 min before</option><option value="15">15 min before</option><option value="60">1 hour before</option><option value="1440">1 day before</option></select></label>
                  </div>
                  <label className="text-sm font-medium text-slate-800">Notes<textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className={`${inputClass} min-h-20`} /></label>
                </div>
              </details>
              {conflict ? (
                <ConflictNotice
                  report={conflict}
                  busy={saving}
                  onPick={(slot) => {
                    const start = new Date(slot.start);
                    const end = new Date(slot.end);
                    const next = { ...form, date: toDateInput(start), start: toTimeInput(start), end: toTimeInput(end) };
                    setForm(next);
                    void saveEvent(next);
                  }}
                  onSaveAnyway={() => void saveEvent(form, true)}
                />
              ) : null}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button disabled={saving} type="submit" className="rounded-full bg-slate-950 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60">{saving ? "Saving…" : editingEvent ? "Save changes" : "Add event"}</button>
                <button type="button" onClick={() => setDialog(null)} className={secondaryButtonClass}>Cancel</button>
                {editingEvent ? <button type="button" onClick={() => void deleteEvent()} disabled={saving} className="ml-auto rounded-full border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-60">Delete</button> : null}
              </div>
            </form>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function DayAgenda({
  occurrences,
  projects,
  projectTitle,
  onSelect,
  onAdd,
}: {
  occurrences: Occurrence[];
  projects: CalendarProject[];
  projectTitle: (id: string) => string;
  onSelect: (occurrence: Occurrence) => void;
  onAdd: () => void;
}) {
  const total = occurrences.filter((occurrence) => !occurrence.event.allDay).reduce((sum, occurrence) => sum + minutesBetween(occurrence.start, occurrence.end), 0);
  return (
    <aside className="rounded-2xl border border-teal-100 bg-teal-50/40 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-slate-950">{occurrences.length ? `${occurrences.length} event${occurrences.length === 1 ? "" : "s"}` : "Nothing scheduled"}</p>
        {total ? <p className="text-xs text-slate-500">{formatDuration(total)} booked</p> : null}
      </div>
      <ol className="mt-3 space-y-2">
        {occurrences.map((occurrence) => (
          <li key={occurrence.key}>
            <button type="button" onClick={() => onSelect(occurrence)} className="flex w-full gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left hover:border-slate-300">
              <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${colorFor(occurrence.event.projectId, projects).dot}`} />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium text-slate-500">
                  {occurrence.event.allDay ? "All day" : `${formatTime(occurrence.start)} – ${formatTime(occurrence.end)} · ${formatDuration(minutesBetween(occurrence.start, occurrence.end))}`}
                </span>
                <span className="block truncate text-sm font-semibold text-slate-950">{occurrence.event.title}</span>
                <span className="block truncate text-xs text-slate-500">
                  {projectTitle(occurrence.event.projectId)}
                  {occurrence.event.task ? ` · Goal: ${occurrence.event.task.title}` : ""}
                  {occurrence.event.outcomes?.[occurrence.dateKey] === "done" ? " · ✓ Done" : occurrence.event.outcomes?.[occurrence.dateKey] === "missed" ? " · Missed" : ""}
                  {occurrence.event.recurrence !== "NONE" ? ` · Repeats ${occurrence.event.recurrence.toLowerCase()}` : ""}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <button type="button" onClick={onAdd} className="mt-3 w-full rounded-full border border-dashed border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-white">+ Add an event this day</button>
    </aside>
  );
}

function ProjectTasksPanel({
  project,
  tasks,
  events,
  activeFilter,
  onSchedule,
  onAddEvent,
  onShowEvents,
  onOpenOccurrence,
}: {
  project: CalendarProject | null;
  tasks: CalendarTask[];
  events: CalendarEvent[];
  activeFilter: string | null;
  onSchedule: (task: CalendarTask) => void;
  onAddEvent: (task: CalendarTask) => void;
  onShowEvents: (task: CalendarTask) => void;
  onOpenOccurrence: (event: CalendarEvent) => void;
}) {
  const now = new Date();
  return (
    <section className="ai-card rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500"><SectionIcon name="goals" />Goals in {project?.title ?? "this project"}</p>
          <h3 className="mt-1 text-lg font-semibold text-slate-950">Put events for your goals on the calendar</h3>
        </div>
      </div>
      {tasks.length ? (
        <ul className="mt-4 divide-y divide-slate-100">
          {tasks.map((task) => {
            const linked = events.filter((event) => event.taskId === task.id).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
            const progress = goalProgress(linked.map(toGoalEvent), now);
            const next = progress.next;
            const showing = activeFilter === task.id;
            return (
              <li key={task.id} className="py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900">{task.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {describeGoalProgress(progress).replace(/^no events planned$/, "No events yet")}
                      {task.dueAt ? ` · target ${new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(task.dueAt))}` : ""}
                      {next ? ` · next ${new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(new Date(next.start))} ${formatTime(next.start)}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => onSchedule(task)} className="flex items-center gap-1.5 rounded-full bg-teal-700 py-1 pl-1.5 pr-3 text-xs font-medium text-white hover:bg-teal-800"><LogoMark small />Schedule with Mate-E</button>
                    <button type="button" onClick={() => onAddEvent(task)} className={smallButton}>Add event</button>
                    {linked.length ? <button type="button" onClick={() => onShowEvents(task)} aria-pressed={showing} className={showing ? smallButtonActive : smallButton}>{showing ? "Showing on calendar" : "Show on calendar"}</button> : null}
                  </div>
                </div>
                {showing && linked.length ? (
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {linked.map((event) => (
                      <li key={event.id}>
                        <button type="button" onClick={() => onOpenOccurrence(event)} className="rounded-full border border-cyan-200 bg-cyan-50 px-2.5 py-1 text-xs text-cyan-900 hover:bg-cyan-100">
                          {new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(new Date(event.startsAt))} · {formatTime(event.startsAt)}–{formatTime(event.endsAt)}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-slate-600">No goals in this project yet. Add one on the Do page, or link an event to a new goal.</p>
      )}
    </section>
  );
}

const inputClass = "mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100 disabled:bg-slate-100";
const secondaryButtonClass = "rounded-full border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50";
const iconButton = "flex h-9 w-9 items-center justify-center rounded-full border border-slate-300 bg-white text-lg text-slate-700 hover:bg-slate-50";
const segment = "rounded-full px-3 py-1.5 text-sm font-medium text-slate-600 hover:text-slate-950";
const segmentActive = "rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-slate-950 shadow-sm";
const smallButton = "rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-50";
const smallButtonActive = "rounded-full border border-cyan-400 bg-cyan-50 px-3 py-1.5 text-xs font-medium text-cyan-900";

function exportCalendar(events: CalendarEvent[]) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Mate-E//Calendar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const event of events) {
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${event.id}@mate-e`);
    lines.push(`DTSTAMP:${formatIcsDate(new Date())}`);
    lines.push(`DTSTART:${formatIcsDate(new Date(event.startsAt))}`);
    lines.push(`DTEND:${formatIcsDate(new Date(event.endsAt))}`);
    lines.push(`SUMMARY:${escapeIcs(event.title)}`);
    if (event.description) lines.push(`DESCRIPTION:${escapeIcs(event.description)}`);
    if (event.recurrence !== "NONE") {
      const rule = `FREQ=${event.recurrence}${event.recurrenceUntil ? `;UNTIL=${formatIcsDate(new Date(event.recurrenceUntil))}` : ""}`;
      lines.push(`RRULE:${rule}`);
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  const blob = new Blob([`${lines.join("\r\n")}\r\n`], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "mate-e-calendar.ics";
  anchor.click();
  URL.revokeObjectURL(url);
  toast.success("Calendar exported.");
}

function formatIcsDate(value: Date) {
  return value.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function escapeIcs(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

/** The calendar's event as the goal-progress helpers expect it. */
function toGoalEvent(event: CalendarEvent): GoalEvent {
  return {
    id: event.id,
    title: event.title,
    taskId: event.taskId,
    startsAt: new Date(event.startsAt),
    endsAt: new Date(event.endsAt),
    timezone: event.timezone,
    recurrence: event.recurrence,
    recurrenceUntil: event.recurrenceUntil ? new Date(event.recurrenceUntil) : null,
    outcomes: event.outcomes ?? {},
    allDay: event.allDay,
  };
}

/** "Did you do this?" for an event of a goal that has started. Tap the chosen answer again to clear it. */
function EventCheck({ goalTitle, outcome, onChange }: { goalTitle: string; outcome: "done" | "missed" | null; onChange: (outcome: "done" | "missed" | null) => void }) {
  const base = "rounded-full px-3 py-1.5 text-xs font-medium";
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2">
      <p className="min-w-0 flex-1 text-sm text-emerald-950">
        {outcome === "done" ? <>Done. It counts toward <span className="font-medium">{goalTitle}</span>.</> : outcome === "missed" ? "Marked as missed." : <>Did you do this for <span className="font-medium">{goalTitle}</span>?</>}
      </p>
      <button type="button" aria-pressed={outcome === "done"} onClick={() => onChange(outcome === "done" ? null : "done")} className={`${base} ${outcome === "done" ? "bg-emerald-700 text-white" : "border border-emerald-300 bg-white text-emerald-900"}`}>Done</button>
      <button type="button" aria-pressed={outcome === "missed"} onClick={() => onChange(outcome === "missed" ? null : "missed")} className={`${base} ${outcome === "missed" ? "bg-slate-700 text-white" : "border border-slate-300 bg-white text-slate-700"}`}>Missed</button>
    </div>
  );
}

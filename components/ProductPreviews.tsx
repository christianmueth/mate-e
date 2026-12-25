import type { CSSProperties, ReactNode } from "react";
import { DemoCursor, type CursorStop } from "@/components/Demo";
import SlideView from "@/components/SlideView";
import { emptySlide, type Slide } from "@/lib/presentationContent";

/**
 * Small, static HTML previews of Mate-E's pages for the homepage carousel: a browser
 * window with sample data, drawn in the app's own styles instead of a screenshot.
 * Each is one image to assistive tech (role="img" with a description).
 * Labels every window repeats are drawn with CSS (.mock-label), so they aren't counted as the page's own text.
 *
 * In a carousel each one plays as if someone were using the page (DemoStage): demo-* classes
 * bring parts in at their time, and a DemoCursor clicks. The markup is the finished page, which
 * is what shows when nothing plays.
 */

/** Timing for a demo-* animation: start after `d` seconds; `t` is its length and `n` its typing steps. */
export function demoAt(d: number, t?: number, n?: number) {
  return { "--d": `${d}s`, ...(t ? { "--t": `${t}s` } : {}), ...(n ? { "--n": n } : {}) } as CSSProperties;
}
const at = demoAt;

export function BrowserFrame({ url, label, children, cursor }: { url: string; label: string; children: ReactNode; cursor?: CursorStop[] }) {
  return (
    <div role="img" aria-label={label} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_18px_50px_rgba(15,118,110,0.14)]">
      {/* A plain browser toolbar (back, forward, reload, address bar), not any one OS's window chrome. */}
      <div className="flex items-center gap-1.5 border-b border-slate-200 bg-slate-50 px-2.5 py-1.5">
        <span className="flex items-center gap-0.5 text-slate-400" aria-hidden="true">
          <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5l-5 5 5 5" /></svg>
          <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 text-slate-300" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 5l5 5-5 5" /></svg>
          <svg viewBox="0 0 20 20" className="ml-0.5 h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15.5 10a5.5 5.5 0 1 1-1.6-3.9" /><path d="M15.5 4v3.5H12" /></svg>
        </span>
        <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate rounded-md border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] text-slate-500">
          <svg viewBox="0 0 16 16" className="h-3 w-3 shrink-0 text-slate-400" fill="currentColor" aria-hidden="true">
            <path d="M8 1a3.5 3.5 0 0 0-3.5 3.5V6H4a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-.5V4.5A3.5 3.5 0 0 0 8 1Zm2 5H6V4.5a2 2 0 1 1 4 0V6Z" />
          </svg>
          <span className="truncate">{url}</span>
        </span>
      </div>
      <div className="flex items-center justify-between border-b border-teal-50 bg-white px-4 py-2">
        <span className="mock-label text-xs font-semibold text-teal-950" data-label="Mate-E" />
        <span className="flex items-center gap-1.5">
          {["Do", "Plan", "Capture"].map((tab) => (
            <span key={tab} data-label={tab} className={`mock-label rounded-full px-2.5 py-0.5 text-[10px] font-medium ${url.endsWith(tab === "Do" ? "/do" : `/${tab.toLowerCase()}`) ? "bg-gradient-to-r from-teal-900 to-teal-600 text-white" : "border border-slate-200 text-slate-600"}`} />
          ))}
        </span>
      </div>
      <div className="bg-[radial-gradient(circle_at_top,rgba(45,212,191,0.10),transparent_55%),linear-gradient(180deg,#f7fffd_0%,#ffffff_100%)] relative p-3 sm:p-4">{children}{cursor ? <DemoCursor stops={cursor} /> : null}</div>
    </div>
  );
}

const card = "rounded-xl border border-slate-200 bg-white p-3 shadow-sm";
const eyebrow = "text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-500";

export function PlannerPreview() {
  const goals = [
    { title: "Send the Wrenfield proposal", meta: "Due Thu", done: 2, total: 4 },
    { title: "Launch the consulting website", meta: "Due Jan 15", done: 3, total: 5 },
    { title: "Q1 client newsletter", meta: "No date", done: 0, total: 2 },
  ];
  return (
    <BrowserFrame
      url="mate-e.com/do"
      label="Preview of the Mate-E Do page: the AI assistant answers What should I do next? by picking the Wrenfield proposal and booking time for it, next to a goals list with progress bars"
      cursor={[{ at: 0.3, target: "ask", click: true }]}
    >
      <div className="grid gap-3 sm:grid-cols-[1.25fr_1fr]">
        <div className={card}>
          <p className={eyebrow}>Assistant</p>
          <div className="mt-2 space-y-2 text-[11px] leading-4">
            <p className="demo-in ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-teal-600 px-3 py-1.5 text-white" style={at(1)}><span className="demo-type inline-block" style={at(1, 0.9, 22)}>What should I do next?</span></p>
            <div className="demo-in max-w-[92%] rounded-2xl rounded-bl-md bg-slate-50 px-3 py-2 text-slate-700" style={at(2.1)}>
              <span className="demo-stream block" style={at(2.2, 1)}>Start the Wrenfield proposal. It&rsquo;s due Thursday and it unblocks the kickoff call.</span>
              <span className="demo-pop mt-1.5 flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] text-emerald-900" style={at(3.3)}>
                ✓ Booked Wed 9:00–11:00
                <span className="ml-auto font-medium underline">Undo</span>
              </span>
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1">
            {["Brainstorm ideas", "Plan this week", "Find the blocker"].map((chip) => (
              <span key={chip} className="rounded-full border border-slate-200 px-2 py-0.5 text-[9px] text-slate-600">{chip}</span>
            ))}
          </div>
          <div data-demo="ask" className="mt-2 rounded-lg border border-slate-200 px-2 py-1.5 text-[10px] text-slate-400">Tell Mate-E what to do…</div>
        </div>
        <div className={card}>
          <div className="flex items-center justify-between">
            <p className={eyebrow}>Goals</p>
            <span className="rounded-full bg-gradient-to-r from-teal-900 to-teal-600 px-2 py-0.5 text-[9px] font-medium text-white">New goal</span>
          </div>
          <ul className="mt-2 space-y-2.5">
            {goals.map((goal, index) => (
              <li key={goal.title}>
                <p className="text-[11px] font-medium leading-4 text-slate-900">{goal.title}</p>
                <p className="text-[9px] text-slate-500">{goal.meta} · {goal.done} of {goal.total} steps</p>
                <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-teal-50">
                  <span className="demo-grow block h-full rounded-full bg-teal-500" style={{ width: `${(goal.done / goal.total) * 100}%`, ...at(0.4 + index * 0.2) }} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </BrowserFrame>
  );
}

/** The Do page as a job arrives by email: Dana's reply shows up, and one sentence to the assistant makes it a goal. */
export function GoalChatPreview() {
  const goals = [
    { title: "Send the Wrenfield proposal", meta: "Due Thu · new", share: 0, isNew: true },
    { title: "Launch the consulting website", meta: "Due Jan 15 · 3 of 5 steps", share: 60, isNew: false },
    { title: "Q1 client newsletter", meta: "No date · 0 of 2 steps", share: 0, isNew: false },
  ];
  return (
    <BrowserFrame url="mate-e.com/do" label="Preview of the Mate-E Do page: an email reply from Dana at Wrenfield asks for a client portal proposal by Thursday, and the AI assistant adds it as a goal, which appears at the top of the goals list" cursor={[{ at: 1, target: "ask", click: true }]}>
      <div className="grid gap-3 sm:grid-cols-[1.25fr_1fr]">
        <div className={card}>
          <div className="demo-in rounded-lg border border-sky-200 bg-sky-50/70 px-2.5 py-2" style={at(0.2)}>
            <p className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-sky-800">
              <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M3 5h14v10H3Z" /><path d="m3 5 7 6 7-6" /></svg>
              Dana replied · Wrenfield
            </p>
            <p className="mt-1 text-[11px] leading-4 text-slate-800">&ldquo;Could you send a proposal for the client portal by Thursday?&rdquo;</p>
          </div>
          <div className="mt-2 space-y-2 text-[11px] leading-4">
            <p className="demo-in ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-teal-600 px-3 py-1.5 text-white" style={at(1.7)}><span className="demo-type inline-block" style={at(1.7, 1, 30)}>Make Dana&rsquo;s proposal a goal for Thursday.</span></p>
            <div className="demo-in max-w-[92%] rounded-2xl rounded-bl-md bg-slate-50 px-3 py-2 text-slate-700" style={at(3)}>
              <span className="demo-stream block" style={at(3.1, 1.1)}>It&rsquo;s on your list, due Thursday. Want me to compare portal options first, so the proposal has facts behind it?</span>
              <span style={at(4.3)} className="demo-pop mt-1.5 flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] text-emerald-900">
                ✓ Added goal &ldquo;Send the Wrenfield proposal&rdquo;
                <span className="ml-auto font-medium underline">Undo</span>
              </span>
            </div>
          </div>
          <div data-demo="ask" className="mt-2.5 rounded-lg border border-slate-200 px-2 py-1.5 text-[10px] text-slate-400">Tell Mate-E what to do…</div>
        </div>
        <div className={card}>
          <p className={eyebrow}>Goals</p>
          <ul className="mt-2 space-y-2.5">
            {goals.map((goal) => (
              <li key={goal.title} className={goal.isNew ? "demo-in demo-flash -mx-1.5 rounded-lg bg-emerald-50 px-1.5 py-1 ring-1 ring-emerald-200" : ""} style={goal.isNew ? at(4.6) : undefined}>
                <p className="text-[11px] font-medium leading-4 text-slate-900">{goal.title}</p>
                <p className="text-[9px] text-slate-500">{goal.meta}</p>
                <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-teal-50">
                  <span className="block h-full rounded-full bg-teal-500" style={{ width: `${goal.share}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </BrowserFrame>
  );
}

/** The Plan page's step-by-step planner, with each step given a time but not yet added. */
export function StepPlanPreview() {
  const steps = [
    { title: "Outline the proposal", time: "Tue 11:00\u201312:00" },
    { title: "Write the first draft", time: "Wed 9:00\u201311:00" },
    { title: "Build the slides", time: "Wed 1:00\u20132:00" },
    { title: "Review and send to Dana", time: "Thu 2:00\u20133:00" },
  ];
  return (
    <BrowserFrame url="mate-e.com/plan" label="Preview of the Mate-E Plan page: the goal Send the Wrenfield proposal broken into four steps, each with a suggested time before Thursday, ready to add to the calendar" cursor={[{ at: 0.3, target: "tab-plan", click: true }, { at: 4, target: "add", click: true }]}>
      <div className={card}>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-[10px]">
          <span className="px-2 py-1 font-semibold text-slate-600">Schedule one event</span>
          <span data-demo="tab-plan" className="rounded-md bg-white px-2 py-1 font-semibold text-teal-900 shadow-sm">Build a step-by-step plan</span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-700">
          <span><span className="text-slate-500">Goal:</span> <span className="demo-type inline-block font-medium text-slate-950" style={at(1, 0.8, 26)}>Send the Wrenfield proposal</span></span>
          <span><span className="text-slate-500">Finish by:</span> Thu 5:00 PM</span>
        </div>
      </div>
      <div className={`${card} mt-2.5`}>
        <ol className="divide-y divide-slate-100">
          {steps.map((step, index) => (
            <li key={step.title} className="demo-in flex items-center gap-2 py-1.5 text-[11px]" style={at(1.9 + index * 0.35)}>
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-600 text-[9px] font-semibold text-white">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate font-medium text-slate-900">{step.title}</span>
              <span className="demo-pop shrink-0 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[9px] font-medium text-violet-900" style={at(2.15 + index * 0.35)}>{step.time}</span>
            </li>
          ))}
        </ol>
        <span data-demo="add" className="demo-press mt-2 block w-fit rounded-full bg-gradient-to-r from-teal-900 to-teal-600 px-3 py-1 text-[10px] font-medium text-white" style={at(4.7)}>Add 4 events to the calendar</span>
      </div>
    </BrowserFrame>
  );
}

type GridEvent = { day: number; start: number; span: number; title: string; tone: "meeting" | "booked" | "review" };

const TONES: Record<GridEvent["tone"], string> = {
  meeting: "border-sky-200 bg-sky-50 text-sky-900",
  booked: "border-violet-300 bg-violet-100 text-violet-900",
  review: "border-teal-200 bg-teal-50 text-teal-900",
};

export function CalendarPreview() {
  // start: 0 = 9 AM, in hours; span in hours.
  const events: GridEvent[] = [
    { day: 0, start: 0, span: 1, title: "Team standup", tone: "meeting" },
    { day: 0, start: 4, span: 1, title: "Client call", tone: "meeting" },
    { day: 1, start: 0, span: 1, title: "Team standup", tone: "meeting" },
    { day: 1, start: 2, span: 2, title: "Wrenfield proposal", tone: "booked" },
    { day: 2, start: 0, span: 2, title: "Final report", tone: "booked" },
    { day: 2, start: 3, span: 1, title: "Lunch with Sam", tone: "meeting" },
    { day: 3, start: 1, span: 2, title: "Client workshop", tone: "meeting" },
    { day: 3, start: 5, span: 1, title: "Final report", tone: "booked" },
    { day: 4, start: 5, span: 1, title: "Weekly review", tone: "review" },
  ];
  return (
    <BrowserFrame
      url="mate-e.com/plan"
      label="Preview of the Mate-E calendar: Mate-E suggests two blocks for a three-hour final report due Friday, and the week view shows them in purple between existing meetings"
      cursor={[{ at: 0.6, target: "add", click: true }]}
    >
      <div className={card}>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-[10px]">
          <span className="rounded-md bg-white px-2 py-1 font-semibold text-teal-900 shadow-sm">Schedule one event</span>
          <span className="px-2 py-1 font-semibold text-slate-600">Build a step-by-step plan</span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-700">
          <span><span className="text-slate-500">Needs time:</span> <span className="font-medium text-slate-950">Final report</span></span>
          <span><span className="text-slate-500">Hours:</span> 3</span>
          <span><span className="text-slate-500">Finish by:</span> Fri 5:00 PM</span>
          <span data-demo="add" className="demo-press ml-auto rounded-full bg-gradient-to-r from-teal-900 to-teal-600 px-2 py-0.5 text-[9px] font-medium text-white" style={at(1.3)}>Add 2 blocks to calendar</span>
        </div>
      </div>
      <WeekGrid events={events} bookedFrom={1.7} />
    </BrowserFrame>
  );
}

/** The week after the plan is added: its four steps (matching StepPlanPreview) between the week's meetings. */
export function WeekPreview() {
  const events: GridEvent[] = [
    { day: 0, start: 0, span: 1, title: "Team standup", tone: "meeting" },
    { day: 0, start: 4, span: 1, title: "Client call", tone: "meeting" },
    { day: 1, start: 0, span: 1, title: "Team standup", tone: "meeting" },
    { day: 1, start: 2, span: 1, title: "Outline", tone: "booked" },
    { day: 2, start: 0, span: 2, title: "First draft", tone: "booked" },
    { day: 2, start: 3, span: 1, title: "Lunch with Sam", tone: "meeting" },
    { day: 2, start: 4, span: 1, title: "Build slides", tone: "booked" },
    { day: 3, start: 1, span: 2, title: "Client workshop", tone: "meeting" },
    { day: 3, start: 5, span: 1, title: "Review and send", tone: "booked" },
    { day: 4, start: 5, span: 1, title: "Weekly review", tone: "review" },
  ];
  return (
    <BrowserFrame url="mate-e.com/plan" label="Preview of the Mate-E calendar: the four steps of the Wrenfield proposal, in purple, booked between existing meetings from Tuesday to Thursday" cursor={[{ at: 3.3, target: "First draft", click: true }]}>
      <div className={`${card} flex items-center gap-2 text-[10px]`}>
        <span className="min-w-0 truncate font-semibold text-slate-950">Send the Wrenfield proposal</span>
        <span className="demo-pop shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-medium text-emerald-800" style={at(2.4)}>✓ 4 events added</span>
        <span className="ml-auto hidden shrink-0 text-slate-500 sm:inline">Due Thu</span>
      </div>
      <WeekGrid events={events} bookedFrom={0.5} />
    </BrowserFrame>
  );
}

/** Monday to Friday, 9 AM to 4 PM. An event's start is hours after 9 AM. */
function WeekGrid({ events, bookedFrom = 0 }: { events: GridEvent[]; bookedFrom?: number }) {
  // Booked events pop in one after another, in time order.
  const booked = events.filter((event) => event.tone === "booked").sort((a, b) => a.day - b.day || a.start - b.start);
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  const hours = ["9", "10", "11", "12", "1", "2", "3"];
  const rowHeight = 22;
  return (
    <div className={`${card} mt-2.5 p-2`}>
      <div className="grid grid-cols-[22px_repeat(5,1fr)] gap-x-1">
        <span />
        {days.map((day) => (
          <span key={day} className="pb-1 text-center text-[9px] font-semibold uppercase text-slate-500">{day}</span>
        ))}
        <div className="relative" style={{ height: hours.length * rowHeight }}>
          {hours.map((hour, index) => (
            <span key={hour} className="absolute right-0 text-[8px] text-slate-400" style={{ top: index * rowHeight - 4 }}>{hour}</span>
          ))}
        </div>
        {days.map((day, dayIndex) => (
          <div key={day} className="relative rounded-md bg-slate-50/70" style={{ height: hours.length * rowHeight, backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${rowHeight - 1}px, #e2e8f0 ${rowHeight - 1}px, #e2e8f0 ${rowHeight}px)` }}>
            {events.filter((event) => event.day === dayIndex).map((event) => (
              <span
                key={`${event.title}-${event.start}`}
                data-label={`${event.tone === "booked" ? "✦ " : ""}${event.title}`}
                data-demo={event.title}
                className={`${event.tone === "booked" ? "demo-pop " : ""}mock-label absolute inset-x-0.5 truncate whitespace-nowrap rounded border px-1 py-0.5 text-[8px] font-medium leading-[10px] ${TONES[event.tone]}`}
                style={{ top: event.start * rowHeight + 1, height: event.span * rowHeight - 2, ...(event.tone === "booked" ? at(bookedFrom + booked.indexOf(event) * 0.4) : {}) }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function DocumentPreview() {
  const sections = [
    { heading: "What we propose", items: ["A new client portal with a simple sign-in", "One dashboard per client, always up to date", "A weekly check-in every Tuesday"] },
    { heading: "Timeline", items: ["Design review: first week", "Build and test: weeks two to five", "Launch: January 15"] },
  ];
  return (
    <BrowserFrame
      url="mate-e.com/capture"
      label="Preview of a client proposal written by Mate-E, with a summary, what is proposed and a timeline, next to an Edit with Mate-E panel offering Tighten it up, Fix grammar and clarity and Turn it into bullet points"
      cursor={[{ at: 3.9, target: "Tighten it up", click: true }]}
    >
      <div className="grid gap-3 sm:grid-cols-[1.5fr_1fr]">
        <div className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-teal-700">Written by Mate-E</p>
            <span className="flex gap-1">
              {["Copy", "Download"].map((action) => (
                <span key={action} className="rounded-full border border-slate-200 px-2 py-0.5 text-[9px] text-slate-600">{action}</span>
              ))}
            </span>
          </div>
          <p className="demo-in mt-1 text-sm font-semibold leading-5 text-slate-950" style={at(0.2)}>Proposal: Wrenfield client portal</p>
          <p className="text-[9px] text-slate-500">For the goal: Send the Wrenfield proposal</p>
          <p className="mt-2 text-[10px] font-semibold text-slate-900">Summary</p>
          <p className="demo-stream mt-0.5 text-[10px] leading-4 text-slate-700" style={at(0.5, 1.2)}>
            Wrenfield&rsquo;s clients wait too long for updates. A shared portal gives them one place to see progress, and saves your team the weekly email round-up.
          </p>
          {sections.map((section, sectionIndex) => (
            <div key={section.heading}>
              <p className="demo-in mt-2 text-[10px] font-semibold text-slate-900" style={at(1.8 + sectionIndex)}>{section.heading}</p>
              <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-[10px] leading-4 text-slate-700">
                {section.items.map((item, index) => <li key={item} className="demo-in" style={at(2 + sectionIndex + index * 0.22)}>{item}</li>)}
              </ul>
            </div>
          ))}
        </div>
        <div className={`${card} hidden sm:block`}>
          <p className="text-[11px] font-semibold text-slate-950">Edit with Mate-E</p>
          <p className="mt-0.5 text-[9px] leading-3 text-slate-500">Describe a change, or pick one. You&rsquo;ll see the result before anything is saved.</p>
          <div className="mt-2 flex flex-wrap gap-1">
            {["Tighten it up", "Fix grammar and clarity", "Add a short summary", "Turn it into bullet points"].map((chip, index) => (
              <span key={chip} data-demo={chip} style={index ? undefined : at(4.6)} className={`${index ? "" : "demo-press "}rounded-full border border-slate-200 px-2 py-0.5 text-[9px] text-slate-600`}>{chip}</span>
            ))}
          </div>
          <div className="mt-2 rounded-lg border border-slate-200 px-2 py-1.5 text-[10px] text-slate-400">e.g. Make the intro shorter</div>
          <span className="mt-2 block rounded-full bg-gradient-to-r from-teal-900 to-teal-600 py-1 text-center text-[10px] font-medium text-white">Suggest edit</span>
        </div>
      </div>
    </BrowserFrame>
  );
}

export function ResearchPreview() {
  return (
    <ResearchJob
      label="Preview of Mate-E research: a finished background job comparing scheduling tools, with findings numbered to their web sources and a suggested next goal"
      request="Compare scheduling tools for a five-person consulting team"
      title="Scheduling tools for small consulting teams"
      findings={["Shared calendars matter most for teams that book client calls together.", "Automatic reminders are common, but not on every free plan.", "Most tools connect to Google Calendar; fewer sync both ways."]}
      nextGoal="Try two tools with one client"
    />
  );
}

/** The walkthrough's research job, for the Wrenfield proposal. */
/** The background agent for the Wrenfield proposal: plan goals from the project, plus a written brief. */
export function AgentPlanPreview() {
  const goals = [
    { title: "Compare portal options", when: "Done", done: true },
    { title: "Draft the scope and timeline", when: "Wed", done: false },
    { title: "Price the portal build", when: "Thu morning", done: false },
    { title: "Send the proposal to Dana", when: "Thu", done: false },
  ];
  return (
    <BrowserFrame url="mate-e.com/do" label="Preview of a Mate-E background agent: working from the Wrenfield project, it lays out the proposal plan as four goals with days, and writes a brief on client portal options with its sources" cursor={[{ at: 4.3, target: "doc", click: true }]}>
      <div className={card}>
        <div className="flex items-center justify-between gap-2">
          <p className={eyebrow}>Background agent</p>
          <JobStatus readyAt={3.4} />
        </div>
        <p className="mt-1 text-[11px] font-medium leading-4 text-slate-900">Plan the Wrenfield proposal and write up the portal options</p>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {["Project notes", "Goals", "This week", "Web sources"].map((source, index) => (
            <span key={source} style={at(0.3 + index * 0.18)} className="demo-pop rounded-full border border-teal-200 bg-teal-50/60 px-2 py-0.5 text-[9px] text-teal-900">{source}</span>
          ))}
        </div>
      </div>
      <div className="mt-2.5 grid gap-2.5 sm:grid-cols-[1.2fr_1fr]">
        <div className={card}>
          <p className={eyebrow}>Plan: Send the Wrenfield proposal</p>
          <ul className="mt-2 space-y-1.5">
            {goals.map((goal, index) => (
              <li key={goal.title} className="demo-in flex items-center gap-2 text-[10px] leading-4" style={at(1 + index * 0.4)}>
                <span aria-hidden="true" style={goal.done ? at(3.1) : undefined} className={`${goal.done ? "demo-pop " : ""}flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full ${goal.done ? "bg-emerald-500 text-[8px] text-white" : "border border-slate-300"}`}>{goal.done ? "\u2713" : ""}</span>
                <span className={goal.done ? "text-slate-500 line-through" : "text-slate-900"}>{goal.title}</span>
                <span className="ml-auto shrink-0 text-[9px] text-slate-500">{goal.when}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[9px] text-slate-500">You approve each goal before it&rsquo;s added.</p>
        </div>
        <div data-demo="doc" className={`${card} demo-in`} style={at(2.6)}>
          <p className={eyebrow}>Documentation</p>
          <p className="mt-1.5 text-[11px] font-semibold leading-4 text-slate-950">Client portals for small design studios</p>
          <p className="demo-stream mt-1 text-[10px] leading-4 text-slate-700" style={at(2.9, 0.8)}>Three options compared, with costs and what clients see.</p>
          <p className="mt-1.5 text-[9px] text-slate-500">Brief · 3 sources · saved to Capture</p>
        </div>
      </div>
    </BrowserFrame>
  );
}

function ResearchJob({ label, request, title, findings, nextGoal }: { label: string; request: string; title: string; findings: string[]; nextGoal: string }) {
  return (
    <BrowserFrame url="mate-e.com/do" label={label} cursor={[{ at: 4.2, target: "add", click: true }]}>
      <div className={card}>
        <div className="flex items-center justify-between gap-2">
          <p className={eyebrow}>Background job</p>
          <JobStatus readyAt={3} />
        </div>
        <p className="mt-1 text-[11px] font-medium leading-4 text-slate-900">{request}</p>
      </div>
      <div className={`${card} mt-2.5`}>
        <p className="demo-in text-sm font-semibold leading-5 text-slate-950" style={at(0.6)}>{title}</p>
        <p className="mt-2 text-[10px] font-semibold text-slate-900">Key findings</p>
        <ul className="mt-1 list-disc space-y-1 pl-4 text-[10px] leading-4 text-slate-700">
          {findings.map((text, index) => (
            <li key={text} className="demo-in" style={at(1 + index * 0.55)}>{text} <span className="rounded bg-teal-50 px-1 text-[9px] font-semibold text-teal-800">{index + 1}</span></li>
          ))}
        </ul>
        <p className="mt-2 text-[10px] font-semibold text-slate-900">Sources</p>
        <div className="mt-1 flex flex-wrap gap-1">
          {["1 Product help page", "2 Pricing page", "3 Integration guide"].map((source, index) => (
            <span key={source} style={at(2.7 + index * 0.15)} className="demo-pop rounded-full border border-teal-200 px-2 py-0.5 text-[9px] text-teal-900">{source}</span>
          ))}
        </div>
      </div>
      <div className={`${card} demo-in mt-2.5 flex items-center justify-between gap-2`} style={at(3.3)}>
        <p className="text-[10px] text-slate-700"><span className="font-semibold text-slate-900">Suggested goal:</span> {nextGoal}</p>
        <span data-demo="add" style={at(4.9)} className="demo-press shrink-0 rounded-full border border-slate-200 px-2 py-0.5 text-[9px] font-medium text-slate-700">Add</span>
      </div>
    </BrowserFrame>
  );
}

/** "Working…" while the demo runs, then "Ready" (the finished page shows Ready). */
function JobStatus({ readyAt }: { readyAt: number }) {
  return (
    <span className="relative">
      <span className="demo-pop block rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-medium text-emerald-800" style={at(readyAt)}>Ready</span>
      <span aria-hidden="true" data-label="Working…" className="demo-only mock-label absolute right-0 top-0 whitespace-nowrap rounded-full bg-teal-50 px-2 py-0.5 text-[9px] font-medium text-teal-800" style={at(0, readyAt)} />
    </span>
  );
}

const SAMPLE_DECK: Slide[] = [
  { ...emptySlide("title"), title: "Wrenfield can launch its client portal by January", subtitle: "Proposal for Wrenfield Interiors" },
  { ...emptySlide("bullets"), title: "Clients wait too long for updates", bullets: ["Status lives in four email threads", "Weekly calls repeat the same questions", "New staff can\u2019t find past decisions"] },
  { ...emptySlide("steps"), title: "Three steps to launch", steps: [{ label: "Design", detail: "Review with Dana on Tuesday" }, { label: "Build", detail: "Dashboard first, reporting later" }, { label: "Launch", detail: "Go live January 15" }] },
  { ...emptySlide("closing"), title: "Approve phase one this week", bullets: ["Sign the proposal", "Book the design review"] },
];

export function PresentationPreview() {
  return (
    <BrowserFrame
      url="mate-e.com/capture"
      label="Preview of a slide deck built by Mate-E: the title slide says Wrenfield can launch its client portal by January, with more slides below it and a Download PowerPoint button"
      cursor={[{ at: 2.9, target: "download", click: true }]}
    >
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-teal-700">Capture presentation</p>
            <p className="text-sm font-semibold leading-5 text-slate-950">Wrenfield pitch</p>
          </div>
          <span data-demo="download" className="demo-press rounded-full bg-gradient-to-r from-teal-900 to-teal-600 px-2.5 py-0.5 text-[9px] font-medium text-white" style={at(3.6)}>Download PowerPoint</span>
        </div>
        <div className="mt-2 grid gap-2 lg:grid-cols-[1fr_6rem]">
        <div className="demo-in self-start overflow-hidden rounded-lg border border-slate-200" style={at(0.2)}><SlideView slide={SAMPLE_DECK[0]} theme="ocean" index={0} thumbnail /></div>
        <div className="grid grid-cols-4 content-between gap-1.5 lg:grid-cols-1">
          {SAMPLE_DECK.map((slide, index) => (
            <div key={slide.title} style={at(0.6 + index * 0.3)} className={`demo-pop overflow-hidden rounded border-2 ${index ? "border-slate-200" : "border-teal-500"}`}><SlideView slide={slide} theme="ocean" index={index} thumbnail /></div>
          ))}
        </div>
        </div>
        <p className="demo-stream mt-2 text-[10px] lg:hidden leading-4 text-slate-600" style={at(1.9, 1)}><span className="font-semibold text-slate-900">Speaker notes:</span> Welcome everyone. Start with the deadline, then why it&rsquo;s realistic.</p>
      </div>
    </BrowserFrame>
  );
}

export function EmailPreview() {
  const waiting = [
    { name: "Jordan Lee", subject: "Wrenfield proposal", status: "Replied · asked for pricing", tone: "bg-emerald-50 text-emerald-800", action: "Draft reply" },
    { name: "Sam Patel", subject: "Contract review", status: "No reply in 4 days", tone: "bg-amber-50 text-amber-800", action: "Follow up" },
    { name: "Priya Shah", subject: "Kickoff call times", status: "Waiting · nudge Fri", tone: "bg-slate-100 text-slate-600", action: null },
  ];
  return (
    <BrowserFrame
      url="mate-e.com/do"
      label="Preview of Mate-E's email follow-ups: a Waiting on list shows one client who replied asking for pricing and one with no reply in four days, with a follow-up email drafted and ready to send"
      cursor={[{ at: 1.2, target: "follow", click: true }, { at: 4.1, target: "send", click: true }]}
    >
      <div className={card}>
        <div className="flex items-center justify-between">
          <p className={eyebrow}>Email · Waiting on</p>
          <span className="rounded-full bg-gradient-to-r from-teal-900 to-teal-600 px-2 py-0.5 text-[9px] font-medium text-white">Write an email</span>
        </div>
        <ul className="mt-2 divide-y divide-slate-100">
          {waiting.map((item, index) => (
            <li key={item.name} className="demo-in flex items-center gap-2 py-1.5" style={at(0.2 + index * 0.3)}>
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-100 text-[9px] font-semibold text-teal-800">
                {item.name.split(" ").map((part) => part[0]).join("")}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] font-medium text-slate-900">{item.name} · <span className="font-normal text-slate-600">{item.subject}</span></span>
                <span className={`mt-0.5 inline-block rounded-full px-1.5 py-px text-[9px] font-medium ${item.tone}`}>{item.status}</span>
              </span>
              {item.action ? <span data-demo={item.action === "Follow up" ? "follow" : undefined} style={item.action === "Follow up" ? at(1.9) : undefined} className={`${item.action === "Follow up" ? "demo-press " : ""}shrink-0 rounded-full border border-teal-200 px-2 py-0.5 text-[9px] font-medium text-teal-900`}>{item.action}</span> : null}
            </li>
          ))}
        </ul>
      </div>
      <div className={`${card} demo-in mt-2.5`} style={at(2.3)}>
        <p className={eyebrow}>Follow-up to Sam Patel · drafted by Mate-E</p>
        <p className="demo-stream mt-1.5 text-[11px] leading-4 text-slate-700" style={at(2.4, 1.3)}>
          Hi Sam, just checking in on the contract I sent over last Tuesday. Happy to walk through any questions on a quick call this week.
          Would Thursday work?
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <span data-demo="send" style={at(4.8)} className="demo-press rounded-full bg-gradient-to-r from-teal-900 to-teal-600 px-2.5 py-0.5 text-[9px] font-medium text-white">Send</span>
          <span className="rounded-full border border-slate-200 px-2.5 py-0.5 text-[9px] font-medium text-slate-700">Send later</span>
          <span className="rounded-full border border-slate-200 px-2.5 py-0.5 text-[9px] font-medium text-slate-700">Edit</span>
        </div>
      </div>
    </BrowserFrame>
  );
}

/** The Capture page sending the finished work: an email to Dana written from the notes, sent through Gmail, with Mate-E waiting on her reply. */
export function SendEmailPreview() {
  return (
    <BrowserFrame url="mate-e.com/capture" label="Preview of the Mate-E Capture page: an email to Dana at Wrenfield, written from the proposal notes, ready to send now or later through Gmail, with Mate-E set to check back in 3 days if she hasn't replied" cursor={[{ at: 3.3, target: "send", click: true }]}>
      <div className={card}>
        <div className="flex items-center justify-between gap-2">
          <p className={eyebrow}>Send as email · written by Mate-E</p>
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-medium text-emerald-800">Gmail connected</span>
        </div>
        <dl className="mt-2 space-y-1 border-b border-slate-100 pb-2 text-[11px]">
          <div className="flex gap-2"><dt className="w-12 shrink-0 text-slate-500">To</dt><dd className="demo-type inline-block text-slate-900" style={at(0.3, 0.7, 26)}>Dana · Wrenfield Interiors</dd></div>
          <div className="flex gap-2"><dt className="w-12 shrink-0 text-slate-500">Subject</dt><dd className="demo-type inline-block font-medium text-slate-900" style={at(1, 0.6, 22)}>Client portal proposal</dd></div>
        </dl>
        <p className="demo-stream mt-2 text-[11px] leading-4 text-slate-700" style={at(1.7, 1.4)}>
          Hi Dana, following our call, here&rsquo;s the plan for the client portal: three options, what each costs, and a timeline to go live by January 15. Could we walk through it on Thursday?
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span data-demo="send" className="demo-press rounded-full bg-gradient-to-r from-teal-900 to-teal-600 px-2.5 py-0.5 text-[9px] font-medium text-white" style={at(4)}>Send</span>
          <span className="rounded-full border border-slate-200 px-2.5 py-0.5 text-[9px] font-medium text-slate-700">Send later</span>
          <span className="rounded-full border border-slate-200 px-2.5 py-0.5 text-[9px] font-medium text-slate-700">Edit</span>
        </div>
      </div>
      <div className={`${card} demo-in mt-2.5 flex items-center gap-2`} style={at(4.5)}>
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-100 text-[9px] font-semibold text-teal-800">D</span>
        <span className="min-w-0 flex-1 text-[11px] leading-4 text-slate-700"><span className="font-medium text-slate-900">Waiting on Dana</span> · no reply by Monday brings it back with a nudge drafted</span>
      </div>
    </BrowserFrame>
  );
}

/**
 * What you get back: the time (one worked example, stated on the page, because Mate-E has no
 * measured average to quote), then what that time feels like. Each benefit pairs a number with a
 * feeling and the moment in the day you notice it, so the figures read as your day, not a spec sheet.
 */

const WEEK = [
  { label: "handed to Mate-E", hours: 8, className: "bg-gradient-to-r from-teal-400 to-indigo-400" },
  { label: "busywork you keep", hours: 8, className: "bg-teal-800" },
  { label: "your real work", hours: 24, className: "bg-teal-50 ring-1 ring-inset ring-teal-100" },
];

const BENEFITS = [
  {
    feeling: "Efficient",
    metric: "4 jobs",
    metricLabel: "drafted for you",
    text: "Emails, documents, research and slides start as finished drafts. You edit and decide instead of facing a blank page.",
    moment: "11:00",
    momentText: "The proposal is already written.",
    icon: "M13 3 5 13h6l-1 8 8-10h-6l1-8Z",
  },
  {
    feeling: "Energized",
    metric: "24/7",
    metricLabel: "background agents",
    text: "Research and planning keep moving while you\u2019re in meetings or offline. You come back to progress, not a backlog.",
    moment: "14:00",
    momentText: "The research finished over lunch.",
    icon: "M12 21c4.400 0 7-2.900 7-6.700 0-3.300-2.300-5.600-4-7.300-.4 2-1.500 3.200-2.800 3.800C12.500 7.500 11 5 8.500 3 8.700 6.500 5 9 5 14.300 5 18.100 7.600 21 12 21Z",
  },
  {
    feeling: "Clear-headed",
    metric: "1 workspace",
    metricLabel: "for every project",
    text: "Mate-E knows what\u2019s next and books time for it. The list lives in Mate-E, not in your head.",
    moment: "17:30",
    momentText: "Tomorrow is already planned.",
    icon: "M12 3v2m0 14v2M5.600 5.600l1.400 1.400m10 10 1.400 1.400M3 12h2m14 0h2M5.600 18.400 7 17M17 7l1.400-1.400M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  },
];

const TRUST = ["0 emails sent without your OK", "Undo on anything the assistant changes", "1 search finds anything you\u2019ve saved"];

export default function TimeSaved() {
  return (
    <div>
      <div className="mx-auto max-w-3xl text-center">
        <p className="ai-title mx-auto w-fit pb-1 text-6xl font-semibold tracking-tight sm:text-7xl">8 hours</p>
        <p className="mt-1 text-lg font-semibold text-teal-950 sm:text-xl">could be handed off each week. That&rsquo;s 52 eight-hour workdays a year.</p>
        <div aria-hidden="true" className="mt-6 flex h-4 gap-1 overflow-hidden rounded-full">
          {WEEK.map((part) => <span key={part.label} className={`rounded-full ${part.className}`} style={{ flexGrow: part.hours }} />)}
        </div>
        <ul className="mt-3 flex flex-wrap justify-center gap-x-5 gap-y-1 text-xs text-slate-600">
          {WEEK.map((part) => (
            <li key={part.label}>
              <span aria-hidden="true" className={`mr-1.5 inline-block h-2.5 w-2.5 rounded-sm align-[-1px] ${part.className}`} />
              <strong className="font-semibold text-slate-800">{part.hours}h</strong> {part.label}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-slate-500">Illustrative example, not a measured average: a 40-hour week with 16 hours of emails, documents, research and slides, half handed off. Allow time to review drafts.</p>
      </div>

      <h3 className="mt-12 text-center text-xl font-semibold tracking-tight text-teal-950 sm:text-2xl">And you feel the difference all day</h3>
      <ul className="mt-6 grid gap-4 md:grid-cols-3">
        {BENEFITS.map((benefit) => (
          <li key={benefit.feeling} className="glow-card flex flex-col rounded-3xl border border-teal-100 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-500 to-indigo-500 text-white shadow-[0_0_22px_rgba(45,212,191,0.4)]">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round"><path d={benefit.icon} /></svg>
              </span>
              <p className="text-xl font-semibold tracking-tight text-teal-950">{benefit.feeling}</p>
            </div>
            <p className="mt-4">
              <span className="text-3xl font-semibold tracking-tight text-teal-700">{benefit.metric}</span>{" "}
              <span className="text-sm font-medium text-slate-600">{benefit.metricLabel}</span>
            </p>
            <p className="mt-2 flex-1 text-sm leading-6 text-slate-700">{benefit.text}</p>
            <p className="mt-4 flex items-center gap-2 rounded-2xl bg-teal-50/70 px-3 py-2 text-sm text-teal-950">
              <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-teal-600" fill="none" stroke="currentColor" strokeWidth="1.800" strokeLinecap="round"><circle cx="10" cy="10" r="7.500" /><path d="M10 6v4l2.500 1.500" /></svg>
              <span><span className="font-semibold tabular-nums">{benefit.moment}</span> {benefit.momentText}</span>
            </p>
          </li>
        ))}
      </ul>

      <ul className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 border-t border-teal-100 pt-6 text-sm text-slate-700">
        {TRUST.map((item) => (
          <li key={item} className="flex items-center gap-2">
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4 text-emerald-600" fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" strokeLinejoin="round"><path d="m5 10.500 3 3 7-7.500" /></svg>
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

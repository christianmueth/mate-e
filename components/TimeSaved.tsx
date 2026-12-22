/**
 * What you get back: the time, said without a figure because Mate-E has no measured average to
 * quote, then what that time feels like. Each benefit says plainly what Mate-E does, the feeling
 * it gives and the moment in the day you notice it, so it reads as your day, not a spec sheet.
 */

const BENEFITS = [
  {
    feeling: "Efficient",
    headline: "Start from a finished draft",
    text: "Ask for an email, a proposal, a research report or a slide deck, and Mate-E writes the first version. You edit and decide instead of facing a blank page.",
    moment: "11:00",
    momentText: "The proposal is already written.",
    icon: "M13 3 5 13h6l-1 8 8-10h-6l1-8Z",
  },
  {
    feeling: "Energized",
    headline: "Work keeps moving without you",
    text: "Background agents research and plan while you\u2019re in meetings or offline. You come back to progress, not a backlog.",
    moment: "14:00",
    momentText: "The research finished over lunch.",
    icon: "M12 21c4.4 0 7-2.9 7-6.7 0-3.3-2.3-5.6-4-7.3-.4 2-1.5 3.2-2.8 3.8C12.5 7.5 11 5 8.5 3 8.7 6.5 5 9 5 14.3 5 18.1 7.6 21 12 21Z",
  },
  {
    feeling: "Clear-headed",
    headline: "Always know what\u2019s next",
    text: "Goals, calendar and notes sit in one place. Mate-E knows what comes next and books time for it, so the list lives in Mate-E, not in your head.",
    moment: "17:30",
    momentText: "Tomorrow is already planned.",
    icon: "M12 3v2m0 14v2M5.6 5.6 7 7m10 10 1.4 1.4M3 12h2m14 0h2M5.6 18.4 7 17M17 7l1.4-1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  },
];

const TRUST = ["No email goes out without your OK", "Undo on anything the assistant changes", "Search finds anything you\u2019ve saved"];

export default function TimeSaved() {
  return (
    <div>
      <div className="mx-auto max-w-3xl text-center">
        <h2 id="time-saved" className="ai-title mx-auto w-fit text-balance pb-1 text-4xl font-semibold tracking-tight sm:text-6xl">You get hours back each week.</h2>
        <p className="mt-2 text-balance text-lg font-semibold text-teal-950 sm:text-xl">That can add up to several weeks of workdays a year.</p>
        <p className="mx-auto mt-3 max-w-xl text-balance text-sm leading-6 text-slate-600">
          When you hand off half the emails, documents, research and slides in a typical week. Allow some time to review.
        </p>
      </div>

      <h3 className="mt-12 text-center text-xl font-semibold tracking-tight text-teal-950 sm:text-2xl">And you feel the difference all day</h3>
      <ul className="mt-6 grid gap-4 md:grid-cols-3">
        {BENEFITS.map((benefit) => (
          <li key={benefit.feeling} className="glow-card flex flex-col rounded-3xl border border-teal-100 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-500 to-indigo-500 text-white shadow-[0_0_22px_rgba(45,212,191,0.4)]">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={benefit.icon} /></svg>
              </span>
              <p className="text-sm font-semibold uppercase tracking-[0.14em] text-teal-700">{benefit.feeling}</p>
            </div>
            <p className="mt-4 text-xl font-semibold leading-snug tracking-tight text-teal-950">{benefit.headline}</p>
            <p className="mt-2 flex-1 text-sm leading-6 text-slate-700">{benefit.text}</p>
            <p className="mt-4 flex items-center gap-2 rounded-2xl bg-teal-50/70 px-3 py-2 text-sm text-teal-950">
              <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-teal-600" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10" cy="10" r="7.5" /><path d="M10 6v4l2.5 1.5" /></svg>
              <span><span className="font-semibold tabular-nums">{benefit.moment}</span> {benefit.momentText}</span>
            </p>
          </li>
        ))}
      </ul>

      <ul className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 border-t border-teal-100 pt-6 text-sm text-slate-700">
        {TRUST.map((item) => (
          <li key={item} className="flex items-center gap-2">
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4 text-emerald-600" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 10.5 3 3 7-7.5" /></svg>
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

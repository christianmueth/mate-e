/**
 * Time saved, said plainly: one worked example (16 hours a week of drafting, follow-ups,
 * research and slides, half handed off = a workday back), shown as a week, then what that
 * feels like through the day. Mate-E has no measured average to quote, so the example's
 * numbers are stated on the page.
 */

const WEEK_HOURS = 40;
const BUSY_HOURS = 16;
const HANDED_OFF = 8;

const DAY = [
  { time: "8:30", feeling: "Clear-headed", text: "Your daily briefing says what matters today. You start with a plan, not a pile.", icon: "M12 3v2m0 14v2M5.6 5.6l1.4 1.4m10 10 1.4 1.4M3 12h2m14 0h2M5.6 18.4 7 17M17 7l1.4-1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" },
  { time: "11:00", feeling: "Efficient", text: "The proposal opens as a draft. You edit and decide instead of staring at a blank page.", icon: "M13 3 5 13h6l-1 8 8-10h-6l1-8Z" },
  { time: "14:00", feeling: "Energized", text: "A background agent did the research over lunch. Your energy goes into the work only you can do.", icon: "M12 21c4.400 0 7-2.900 7-6.700 0-3.300-2.300-5.600-4-7.300-.4 2-1.500 3.200-2.800 3.800C12.500 7.500 11 5 8.500 3 8.700 6.500 5 9 5 14.300 5 18.100 7.600 21 12 21Z" },
  { time: "17:30", feeling: "Done for the day", text: "Tomorrow is already on your calendar. You log off without carrying the list in your head.", icon: "M20 14.500A8 8 0 0 1 9.500 4 8 8 0 1 0 20 14.500Z" },
];

export default function TimeSaved() {
  return (
    <div>
      <div className="grid items-center gap-8 md:grid-cols-[1.1fr_1fr]">
        <div className="text-center md:text-left">
          <p className="ai-title w-fit pb-1 text-5xl font-semibold tracking-tight max-md:mx-auto sm:text-6xl">8 hours</p>
          <p className="mt-1 text-xl font-semibold text-teal-950 sm:text-2xl">back every week. That&rsquo;s 52 workdays a year.</p>
          <p className="mt-3 text-base leading-7 text-slate-700">
            Emails, documents, research and slides take two days of a busy week. Hand Mate-E the first draft of half of it and a full
            workday comes back to you.
          </p>
        </div>
        <div className="text-center">
          <div aria-hidden="true" className="mx-auto grid w-fit grid-flow-col grid-rows-8 gap-1.5">
            {Array.from({ length: WEEK_HOURS }, (_, hour) => (
              <span
                key={hour}
                className={`h-3.5 w-9 rounded sm:w-12 ${hour < HANDED_OFF ? "bg-gradient-to-r from-teal-400 to-indigo-400" : hour < BUSY_HOURS ? "bg-teal-800" : "bg-slate-100"}`}
              />
            ))}
          </div>
          <p className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <span><span aria-hidden="true" className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-gradient-to-r from-teal-400 to-indigo-400" />Handed to Mate-E</span>
            <span><span aria-hidden="true" className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-teal-800" />Busywork you keep</span>
            <span><span aria-hidden="true" className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-slate-100 ring-1 ring-slate-200" />Your real work</span>
          </p>
          <p className="mt-2 text-xs text-slate-500">Worked example: 16 hours of busywork in a 40-hour week, half handed off. Allow some time to review.</p>
        </div>
      </div>

      <div className="mt-10 border-t border-teal-100 pt-8">
        <h3 className="text-center text-xl font-semibold tracking-tight text-teal-950 sm:text-2xl">And you feel it all day</h3>
        <ol className="relative mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <span aria-hidden="true" className="absolute left-[12%] right-[12%] top-6 hidden h-0.5 bg-gradient-to-r from-teal-300 via-indigo-300 to-teal-300 lg:block" />
          {DAY.map((moment) => (
            <li key={moment.time} className="relative flex flex-col items-center rounded-3xl border border-teal-100 bg-white/90 px-4 pb-5 pt-3 text-center shadow-sm">
              <span aria-hidden="true" className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-teal-500 to-indigo-500 text-white shadow-[0_0_24px_rgba(45,212,191,0.45)]">
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round"><path d={moment.icon} /></svg>
              </span>
              <p className="mt-2 text-xs font-medium tabular-nums text-slate-500">{moment.time}</p>
              <p className="text-lg font-semibold text-teal-950">{moment.feeling}</p>
              <p className="mt-1 text-balance text-sm leading-6 text-slate-700">{moment.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

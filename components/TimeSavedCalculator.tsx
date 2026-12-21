"use client";

import { useState } from "react";

const SHARES = [
  { label: "A quarter", value: 0.25 },
  { label: "Half", value: 0.5 },
  { label: "Most", value: 0.75 },
];
const WEEK_HOURS = 40;

/**
 * Time handed off, worked out from the visitor's own numbers. Mate-E has no measured average to
 * quote, so this never states one: it only multiplies what they enter, and says so.
 */
export default function TimeSavedCalculator() {
  const [hours, setHours] = useState(12);
  const [share, setShare] = useState(0.5);
  const back = Math.round(hours * share * 2) / 2;
  const days = Math.round((back * 52) / 8);

  return (
    <div className="grid items-center gap-8 md:grid-cols-[1fr_1.1fr]">
      <div className="space-y-6 text-left">
        <div>
          <label htmlFor="busy-hours" className="flex items-baseline justify-between gap-3 text-sm font-medium text-slate-800">
            Hours a week on emails, documents, research and slides
            <span className="shrink-0 text-xl font-semibold text-teal-800">{hours}</span>
          </label>
          <input id="busy-hours" type="range" min={2} max={WEEK_HOURS} value={hours} onChange={(event) => setHours(Number(event.target.value))} className="mt-3 w-full accent-teal-600" />
        </div>
        <fieldset>
          <legend className="text-sm font-medium text-slate-800">How much you hand off</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {SHARES.map((option) => (
              <button
                key={option.label}
                type="button"
                aria-pressed={share === option.value}
                onClick={() => setShare(option.value)}
                className={`rounded-full px-4 py-2 text-sm font-medium ${share === option.value ? "bg-teal-600 text-white" : "border border-teal-200 bg-white text-teal-900 hover:bg-teal-50"}`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="text-center">
        <p aria-live="polite">
          <span className="ai-title block pb-1 text-5xl font-semibold tracking-tight sm:text-6xl">{back} {back === 1 ? "hour" : "hours"}</span>
          <span className="mt-1 block text-base font-medium text-teal-950">back every week. That&rsquo;s {days} workdays a year.</span>
        </p>
        <div aria-hidden="true" className="mx-auto mt-5 grid w-fit grid-flow-col grid-rows-8 gap-1.5">
          {Array.from({ length: WEEK_HOURS }, (_, hour) => (
            <span
              key={hour}
              className={`h-3.5 w-9 rounded transition-colors duration-300 motion-reduce:transition-none sm:w-12 ${hour < back ? "bg-gradient-to-r from-teal-400 to-indigo-400" : hour < hours ? "bg-teal-800" : "bg-slate-100"}`}
            />
          ))}
        </div>
        <p className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-slate-600">
          <span><span aria-hidden="true" className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-gradient-to-r from-teal-400 to-indigo-400" />Handed off</span>
          <span><span aria-hidden="true" className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-teal-800" />Still yours</span>
        </p>
        <p className="mt-2 text-xs text-slate-500">An estimate from your numbers. Allow some time to review.</p>
      </div>
    </div>
  );
}

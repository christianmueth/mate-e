import { chartSvg, formatChartValue, type ChartSpec } from "@/lib/charts";

/**
 * One chart in a briefing or reply: the drawing, with its numbers in a table on request.
 * The SVG comes from lib/charts, which escapes every piece of text it draws.
 */
export default function ChartFigure({ spec }: { spec: ChartSpec }) {
  const single = spec.series.length === 1;
  return (
    <figure className="mate-chart my-2 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="w-full [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: chartSvg(spec) }} />
      <details className="mt-3 text-sm text-slate-700">
        <summary className="cursor-pointer text-xs font-medium text-slate-500 hover:text-slate-800">Show the numbers</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-1.5 pr-4 font-medium" />
                {spec.series.map((entry, at) => (
                  <th key={at} className="py-1.5 pr-4 font-medium">{single ? entry.name || "Value" : entry.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {spec.labels.map((label, row) => (
                <tr key={row} className="border-b border-slate-100 last:border-0">
                  <td className="py-1.5 pr-4 text-slate-900">{label}</td>
                  {spec.series.map((entry, at) => {
                    const value = entry.values[row];
                    return <td key={at} className="py-1.5 pr-4 tabular-nums">{typeof value === "number" ? formatChartValue(value, spec.unit, true) : "–"}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

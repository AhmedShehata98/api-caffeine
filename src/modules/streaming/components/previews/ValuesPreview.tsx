import type { StreamRow } from "../../../../lib/ipc/stream";
import { changeMs, toSeries, valuesWindowMs, type Series } from "../../services/values";
import { personColour } from "../Avatar";

const width = 600;
const height = 96;

const format = (value: number) => value.toLocaleString("en", { maximumFractionDigits: 3 });
const signed = (value: number) => (value > 0 ? `+${format(value)}` : format(value));

/** One series on its own scale, with the latest value large. */
function Chart({ series, colour }: { series: Series; colour: string }) {
  const values = series.points.map((p) => p.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const end = series.points.at(-1)?.atMs ?? 0;
  const x = (atMs: number) => Math.max(0, width - ((end - atMs) / valuesWindowMs) * width);
  const y = (value: number) => (high === low ? height / 2 : height - ((value - low) / (high - low)) * height);
  const line = series.points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.atMs).toFixed(1)} ${y(p.value).toFixed(1)}`).join("");
  const latest = format(values.at(-1) ?? 0);
  return (
    <li>
      <div className="flex items-baseline gap-3">
        <h3 className="min-w-0 flex-1 truncate font-mono text-sm text-on-surface-variant">{series.name}</h3>
        {series.change === null ? null : (
          <p className="shrink-0 text-xs font-semibold tabular-nums">
            {signed(series.change)} in {changeMs / 1000} s
          </p>
        )}
      </div>
      <p className="truncate font-headline text-[2.8125rem] leading-13 tabular-nums">{latest}</p>
      <div className="relative">
        <svg
          role="img"
          aria-label={`${series.name}: now ${latest}, between ${format(low)} and ${format(high)}`}
          viewBox={`0 -3 ${width} ${height + 6}`}
          preserveAspectRatio="none"
          className="block h-24 w-full overflow-visible"
          style={{ color: colour }}
        >
          <path d={`${line}L${width} ${height + 3}L${x(series.points[0]?.atMs ?? end)} ${height + 3}Z`} fill="currentColor" opacity={0.18} />
          <path d={line} fill="none" stroke="currentColor" strokeWidth={3} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {/* Outside the picture, which is stretched to the width. */}
        <span
          aria-hidden
          className="absolute right-0 size-3 translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{ background: colour, top: `${((y(values.at(-1) ?? 0) + 3) / (height + 6)) * 100}%` }}
        />
      </div>
      <p className="flex justify-between pt-1 text-xs text-on-surface-variant tabular-nums">
        <span>Low {format(low)}</span>
        <span>High {format(high)}</span>
      </p>
    </li>
  );
}

export function ValuesPreview({ rows }: { rows: StreamRow[] }) {
  return (
    <ul className="flex flex-col gap-4 pr-1.5">
      {toSeries(rows).map((series, i) => (
        <Chart key={series.name} series={series} colour={personColour(i)} />
      ))}
    </ul>
  );
}

import type { StreamRow } from "../../../../lib/ipc/stream";
import { toSeries, type Series } from "../../services/values";

const width = 300;
const height = 60;

const format = (value: number) => value.toLocaleString("en", { maximumFractionDigits: 3 });

/** One series on its own scale, with the latest value large. */
function Chart({ series }: { series: Series }) {
  const values = series.points.map((p) => p.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const step = width / Math.max(1, values.length - 1);
  const points = values
    .map((v, i) => `${(i * step).toFixed(1)},${(high === low ? height / 2 : height - ((v - low) / (high - low)) * height).toFixed(1)}`)
    .join(" ");
  const latest = format(values.at(-1) ?? 0);
  return (
    <li className="rounded-card bg-surface-container p-3">
      <div className="flex items-baseline gap-2">
        <h3 className="min-w-0 flex-1 truncate font-mono text-sm">{series.name}</h3>
        <p className="shrink-0 font-headline text-headline-s tabular-nums">{latest}</p>
      </div>
      <svg
        role="img"
        aria-label={`${series.name}: now ${latest}, between ${format(low)} and ${format(high)}`}
        viewBox={`0 -2 ${width} ${height + 4}`}
        preserveAspectRatio="none"
        className="h-16 w-full text-primary"
      >
        <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <p className="flex justify-between text-xs text-on-surface-variant tabular-nums">
        <span>Low {format(low)}</span>
        <span>High {format(high)}</span>
      </p>
    </li>
  );
}

export function ValuesPreview({ rows }: { rows: StreamRow[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {toSeries(rows).map((series) => (
        <Chart key={series.name} series={series} />
      ))}
    </ul>
  );
}

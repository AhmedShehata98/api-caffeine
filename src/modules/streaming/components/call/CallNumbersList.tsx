import type { CallNumbers } from "../../services/call/numbers";

export function Numbers({ numbers, sendOnly }: { numbers: CallNumbers; sendOnly: boolean }) {
  const show = (value: number | null, unit: string) => (value === null ? "–" : `${value} ${unit}`);
  const all = [
    ["Round trip", show(numbers.rttMs, "ms")],
    ["Loss", show(numbers.lossPercent, "%")],
    ["Jitter", show(numbers.jitterMs, "ms")],
    [sendOnly ? "Video sent" : "Video", show(numbers.videoKbps, "kbit/s")],
    [sendOnly ? "Sound sent" : "Sound", show(numbers.audioKbps, "kbit/s")],
    ["Codec", numbers.codec ?? "–"],
  ];
  return (
    <dl className="flex flex-wrap gap-x-5 gap-y-1">
      {all.map(([label, value]) => (
        <div key={label} className="flex items-baseline gap-1.5 whitespace-nowrap">
          <dt className="text-xs text-on-surface-variant">{label}</dt>
          <dd className="text-sm tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The colour of a status class: 2xx green, 3xx blue, 4xx amber, 5xx red. */
export function statusColorClass(status: number): string {
  if (status >= 500) return "text-status-5xx";
  if (status >= 400) return "text-status-4xx";
  if (status >= 300) return "text-status-3xx";
  if (status >= 200) return "text-status-2xx";
  return "text-on-surface-variant";
}

export function StatusChip({ status, reason }: { status: number; reason?: string | null }) {
  const label = reason ? `${status} ${reason}` : `${status}`;
  return (
    <span
      className={`inline-block max-w-full truncate rounded-tag bg-current/15 px-2 py-1 text-xs font-semibold ${statusColorClass(status)}`}
    >
      {label}
    </span>
  );
}

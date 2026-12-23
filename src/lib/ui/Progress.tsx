/** Work of unknown length. The label is read out, so say what is loading. */
export function CircularProgress({ label, size = 32 }: { label: string; size?: number }) {
  return (
    <span
      role="progressbar"
      aria-label={label}
      className="inline-block shrink-0 animate-spin rounded-full border-outline-variant border-t-primary"
      style={{ width: size, height: size, borderWidth: size >= 32 ? 4 : 2 }}
    />
  );
}

/** The same as a thin line, above content that stays visible. */
export function LinearProgress({ label }: { label: string }) {
  return (
    <div role="progressbar" aria-label={label} className="h-1 w-full overflow-hidden rounded-full bg-outline-variant">
      <div className="h-full w-1/3 animate-indeterminate rounded-full bg-primary" />
    </div>
  );
}

/** Stands in for a section that is not ported yet (see migration/PLAN.md). */
export function Placeholder({ title, slice }: { title: string; slice: number }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
      <h1 className="font-headline text-2xl">{title}</h1>
      <p className="text-sm text-on-surface-variant">Coming in the Tauri build (slice {slice}).</p>
    </div>
  );
}

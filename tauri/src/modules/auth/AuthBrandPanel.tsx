/** Left pane of the sign-in screen: name, tagline and a small request preview. */
export function AuthBrandPanel() {
  return (
    <aside className="flex h-full flex-col justify-between bg-surface-low p-10" aria-hidden="true">
      <div className="font-headline text-2xl font-semibold text-primary">API Caffeine</div>
      <div className="flex flex-col gap-4">
        <h2 className="font-headline text-4xl font-semibold">Send, inspect, repeat.</h2>
        <p className="text-on-surface-variant">Your collections and environments, on every computer.</p>
        <div className="mt-4 flex flex-col gap-3">
          <div className="flex items-center gap-3 rounded-card bg-surface-container px-3 py-2 font-mono text-sm">
            <span className="rounded-tag bg-status-2xx/20 px-2 py-0.5 text-xs font-semibold text-method-get">GET</span>
            <span className="truncate">
              <span className="text-primary">{"{{baseUrl}}"}</span>/users/42
            </span>
          </div>
          <div className="flex items-center gap-3 font-mono text-xs text-on-surface-variant">
            <span className="rounded-tag bg-status-2xx/20 px-2 py-0.5 font-semibold text-status-2xx">200 OK</span>
            <span>84 ms  1.2 KB</span>
          </div>
        </div>
      </div>
      <div />
    </aside>
  );
}

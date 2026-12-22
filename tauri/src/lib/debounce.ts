/** Collapses a burst of realtime events into one refresh. Port of `Debouncer`. */
export function createDebouncer(delayMs = 300) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    run(action: () => void): void {
      clearTimeout(timer);
      timer = setTimeout(action, delayMs);
    },
    cancel(): void {
      clearTimeout(timer);
    },
  };
}

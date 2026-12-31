import { useCallback, useRef, useState } from "react";

/** Below this width a screen shows one pane. */
const twoPanes = 860;

export function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((element: HTMLDivElement | null) => {
    observer.current?.disconnect();
    if (!element || typeof ResizeObserver === "undefined") return;
    observer.current = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0;
      if (width > 0) setNarrow(width < twoPanes);
    });
    observer.current.observe(element);
  }, []);
  return { ref, narrow };
}

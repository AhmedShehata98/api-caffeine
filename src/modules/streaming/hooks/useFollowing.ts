import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type { StreamRow } from "../../../lib/ipc/stream";

/**
 * Keeps a list at its newest end until the reader scrolls up. `height` is the height of
 * everything in it, and `rowHeight` what one dropped row takes from the top.
 */
export function useFollowing(rows: StreamRow[], height: number, oldestIndexHeight: (removed: number) => number) {
  const scroller = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);
  /** The newest row when the reader stopped following. */
  const [seen, setSeen] = useState(0);
  const last = rows.at(-1)?.sequence ?? 0;
  const unseen = following ? 0 : rows.filter((r) => r.sequence > seen).length;

  useLayoutEffect(() => {
    const element = scroller.current;
    if (following && element) element.scrollTop = element.scrollHeight;
  }, [following, height]);

  // Dropped rows leave from the top; the reader's place must not move with them.
  const oldest = rows[0]?.sequence ?? 0;
  const previous = useRef(oldest);
  const lost = useRef(oldestIndexHeight);
  useLayoutEffect(() => {
    lost.current = oldestIndexHeight;
  });
  useEffect(() => {
    const element = scroller.current;
    if (!following && element && oldest > previous.current) element.scrollTop -= lost.current(oldest - previous.current);
    previous.current = oldest;
  }, [following, oldest]);

  return {
    scroller,
    following,
    unseen,
    follow: () => setFollowing(true),
    /** Reading something stops the list from moving under the reader. */
    hold: () => {
      if (!following) return;
      setFollowing(false);
      setSeen(last);
    },
    /** Scrolling down to the end starts following again. */
    onScrolled: (element: HTMLElement, slack: number) => {
      const atEnd = element.scrollHeight - element.scrollTop - element.clientHeight < slack;
      if (atEnd === following) return;
      setFollowing(atEnd);
      if (!atEnd) setSeen(last);
    },
  };
}

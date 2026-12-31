import { useState } from "react";

/** More rows than any pane shows at once. */
const windowRows = 60;

/** Which of many rows of one height to draw, as the MCP monitor does. */
export function useWindowedRows<T>(rows: T[], rowHeight: number) {
  const [top, setTop] = useState(0);
  // The list can shrink under the scroll position, when a filter changes.
  const first = Math.max(0, Math.min(Math.floor(top / rowHeight) - 5, rows.length - windowRows / 2));
  return { first, shown: rows.slice(first, first + windowRows), height: rows.length * rowHeight, setTop };
}

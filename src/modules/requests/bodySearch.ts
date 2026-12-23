import { SearchQuery, findNext, findPrevious, setSearchQuery } from "@codemirror/search";
import type { EditorView } from "@codemirror/view";

/** Matches counted before the number is shown as "N+". */
const countLimit = 10_000;

export interface SearchStatus {
  count: number;
  /** 0-based position of the match at the cursor, or -1. */
  index: number;
  capped: boolean;
}

/** Selects the first match at or after the cursor and scrolls to it. */
export function startSearch(view: EditorView, text: string): SearchStatus {
  view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: text })) });
  if (text !== "") findNext(view);
  return searchStatus(view, text);
}

export function stepSearch(view: EditorView, text: string, direction: 1 | -1): SearchStatus {
  (direction === 1 ? findNext : findPrevious)(view);
  return searchStatus(view, text);
}

export function clearSearch(view: EditorView): void {
  view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: "" })) });
}

/** How many matches there are (up to a limit) and which one is selected. */
export function searchStatus(view: EditorView, text: string): SearchStatus {
  if (text === "") return { count: 0, index: -1, capped: false };
  const cursor = new SearchQuery({ search: text }).getCursor(view.state);
  const selection = view.state.selection.main;
  let count = 0;
  let index = -1;
  for (let step = cursor.next(); !step.done; step = cursor.next()) {
    if (index === -1 && step.value.from === selection.from && step.value.to === selection.to) index = count;
    count += 1;
    if (count >= countLimit) return { count, index, capped: true };
  }
  return { count, index, capped: false };
}

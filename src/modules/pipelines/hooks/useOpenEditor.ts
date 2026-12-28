import { useEffect } from "react";

import { useDrafts } from "../store/drafts";

/** Counts an editor dialog as open while it is mounted. */
export function useOpenEditor(): void {
  useEffect(() => {
    useDrafts.setState((state) => ({ openEditors: state.openEditors + 1 }));
    return () => useDrafts.setState((state) => ({ openEditors: state.openEditors - 1 }));
  }, []);
}

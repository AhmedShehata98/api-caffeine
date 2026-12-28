import { useEffect } from "react";

import { useCollections } from "../../collections/collections";
import { useRequestTabs } from "../store/tabs";
import { useSavedRequests } from "../hooks/useSavedRequests";

/**
 * Keeps open tabs in step with what is stored: a deleted collection closes its tabs (and drops their
 * edits, also when a teammate deleted it), and renamed or deleted requests update their tabs.
 * Shows nothing.
 */
export function RequestTabsSync() {
  const collections = useCollections().data;
  const saved = useSavedRequests();

  useEffect(() => {
    if (!collections) return;
    const ids = new Set(collections.map((c) => c.id));
    useRequestTabs.getState().closeWhere((tab) => tab.savedRequestId !== null && tab.collectionId !== null && !ids.has(tab.collectionId));
  }, [collections]);

  useEffect(() => {
    if (saved.isLoading || saved.error) return;
    useRequestTabs.getState().reconcile(saved.data);
  }, [saved.data, saved.isLoading, saved.error]);

  return null;
}

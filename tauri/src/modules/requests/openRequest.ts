import type { SavedRequest } from "./models";
import { useRequestTabs } from "./tabs";

/** Opens a saved request in a tab (or shows the one already open). */
export const openSavedRequest = (request: SavedRequest): void => useRequestTabs.getState().openSaved(request);

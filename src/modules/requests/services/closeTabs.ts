import { askConfirm } from "../../../components/dialog/dialogs";
import { isDirty, type RequestTab } from "./models";
import { useRequestTabs } from "../store/tabs";

/** Closes a tab; one with unsaved edits asks first. */
export async function closeRequestTab(tab: RequestTab): Promise<void> {
  if (isDirty(tab)) {
    const discard = await askConfirm({
      title: `Close "${tab.name}"?`,
      message: "This request has unsaved changes that will be lost.",
      confirmLabel: "Discard",
      destructive: true,
    });
    if (!discard) return;
  }
  useRequestTabs.getState().close(tab.id);
}

/** Closes every tab; with unsaved edits it asks once for all of them. */
export async function closeAllRequestTabs(): Promise<void> {
  const unsaved = useRequestTabs.getState().tabs.filter(isDirty).length;
  if (unsaved > 0) {
    const discard = await askConfirm({
      title: "Close all requests?",
      message: `${unsaved} ${unsaved === 1 ? "request has" : "requests have"} unsaved changes that will be lost.`,
      confirmLabel: "Discard",
      destructive: true,
    });
    if (!discard) return;
  }
  useRequestTabs.getState().closeAll();
}

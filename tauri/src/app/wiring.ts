import { queryClient } from "../lib/query";
import { askConfirm } from "../lib/ui/dialogs";
import { setConfirmAccountChange, setConfirmProjectSwitch, setProjectSelector } from "../lib/workspace";
import { getSessionStore } from "../modules/auth/auth";
import { useOrganizationSelection } from "../modules/organization/organization";
import { clearDrafts, clearRun, confirmLeavingPipelines, useRun } from "../modules/pipelines/pipelines";
import { useProjectSelection } from "../modules/project/project";
import { unsavedTabCount, useRequestTabs } from "../modules/requests/requests";

/**
 * Connects modules without importing each other's internals (the Dart app did this
 * with provider overrides in `app/di`). Returns a function that undoes it.
 */
export function wireWorkspace(): () => void {
  setConfirmAccountChange(confirmLeavingPipelines);
  setProjectSelector((projectId) => useProjectSelection.getState().select(projectId));
  // Open requests close when the project or organization changes; unsaved edits ask first.
  setConfirmProjectSwitch(async () => {
    const unsaved = unsavedTabCount();
    if (unsaved > 0) {
      const discard = await askConfirm({
        title: "Discard unsaved changes?",
        message: `Open requests close when you leave this project. ${unsaved} ${
          unsaved === 1 ? "request has" : "requests have"
        } unsaved changes that will be lost.`,
        confirmLabel: "Discard",
        destructive: true,
      });
      if (!discard) return false;
    }
    useRequestTabs.getState().closeAll();
    return true;
  });
  void useOrganizationSelection.getState().load();
  void useProjectSelection.getState().load();

  // Another account must never see the previous one's cached data.
  let userId = getSessionStore().getState().session.user?.id ?? null;
  const unsubscribe = getSessionStore().subscribe((state) => {
    const next = state.session.user?.id ?? null;
    if (next === userId) return;
    userId = next;
    useRequestTabs.getState().closeAll();
    clearDrafts();
    clearRun();
    queryClient.clear();
  });
  // Results belong to the project they ran in.
  const unsubscribeProject = useProjectSelection.subscribe(({ selectedId }) => {
    const run = useRun.getState().run;
    if (run && selectedId !== null && selectedId !== run.projectId) clearRun();
  });
  return () => {
    unsubscribe();
    unsubscribeProject();
  };
}

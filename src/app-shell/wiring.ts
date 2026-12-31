import { queryClient } from "../lib/query";
import { streamingEnabled } from "../lib/features";
import { setConfirmAccountChange, setConfirmProjectSwitch, setProjectSelector, setStreamOpener } from "../lib/workspace";
import { getSessionStore } from "../modules/auth/auth";
import { clearEnvironmentSelection, discardEnvironmentEdits } from "../modules/environments/environments";
import { useOrganizationSelection } from "../modules/organization/organization";
import { clearDrafts, clearRun, useRun } from "../modules/pipelines/pipelines";
import { useProjectSelection } from "../modules/project/project";
import { useRequestTabs } from "../modules/requests/requests";
import { discardStreamWork, openRequestAsStream } from "../modules/streaming/streaming";
import { confirmLeavingProject, confirmLeavingSession } from "./unsavedWork";

/**
 * Connects modules without importing each other's internals (the Dart app did this
 * with provider overrides in `app/di`). Returns a function that undoes it.
 */
export function wireWorkspace(): () => void {
  setConfirmAccountChange(confirmLeavingSession);
  setProjectSelector((projectId) => useProjectSelection.getState().select(projectId));
  // Open requests close when the project or organization changes; unsaved edits ask first.
  setConfirmProjectSwitch(async () => {
    if (!(await confirmLeavingProject())) return false;
    useRequestTabs.getState().closeAll();
    discardEnvironmentEdits();
    discardStreamWork();
    return true;
  });
  if (streamingEnabled) setStreamOpener(openRequestAsStream);
  void useOrganizationSelection.getState().load();
  void useProjectSelection.getState().load();

  // Another account must never see the previous one's cached data.
  let userId = getSessionStore().getState().session.user?.id ?? null;
  const unsubscribe = getSessionStore().subscribe((state) => {
    const next = state.session.user?.id ?? null;
    if (next === userId) return;
    userId = next;
    useRequestTabs.getState().closeAll();
    discardEnvironmentEdits();
    discardStreamWork();
    clearEnvironmentSelection();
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

import { create } from "zustand";

import { askConflict } from "../../../components/dialog/dialogs";
import { showFailure } from "../../../components/toast/toast";
import { requestController } from "./controller";
import { activeTab, useRequestTabs } from "../store/tabs";
import type { Result } from "../../../lib/ipc/result";
import type { SavedRequest } from "./models";

export interface SaveRequestChoice {
  name: string;
  collectionId: string | null;
  newCollectionName: string | null;
}

interface SaveDialogState {
  request: { initialName: string; initialCollectionId: string | null; resolve: (choice: SaveRequestChoice | null) => void } | null;
}

export const useSaveDialog = create<SaveDialogState>(() => ({ request: null }));

const askSaveChoice = (initialName: string, initialCollectionId: string | null) =>
  new Promise<SaveRequestChoice | null>((resolve) => {
    useSaveDialog.setState({
      request: {
        initialName,
        initialCollectionId,
        resolve: (choice) => {
          useSaveDialog.setState({ request: null });
          resolve(choice);
        },
      },
    });
  });

/**
 * Saves the open tab. A new request asks where; a conflict (someone saved first) asks to load theirs
 * or overwrite. Port of `saveActiveRequest`. Returns whether the tab ended up saved.
 */
export async function saveActiveRequest(projectId: string): Promise<boolean> {
  const tab = activeTab(useRequestTabs.getState());
  if (!tab) return false;

  let result: Result<SavedRequest> | null;
  if (tab.savedRequestId !== null) {
    result = await requestController.saveTab(projectId, tab.id);
  } else {
    const choice = await askSaveChoice(tab.name, tab.collectionId);
    if (!choice) return false;
    result =
      choice.newCollectionName !== null
        ? await requestController.saveTabInNewCollection(projectId, tab.id, {
            collectionName: choice.newCollectionName,
            name: choice.name,
          })
        : await requestController.saveTab(projectId, tab.id, {
            ...(choice.collectionId === null ? {} : { collectionId: choice.collectionId }),
            name: choice.name,
          });
  }

  if (!result.ok && result.failure.kind === "conflict") {
    const choice = await askConflict(`request "${tab.name}"`);
    if (choice === null) return false;
    result =
      choice === "reload"
        ? await requestController.reloadTab(projectId, tab.id)
        : await requestController.saveTab(projectId, tab.id, { overwrite: true });
  }
  if (!result.ok) {
    showFailure(result.failure);
    return false;
  }
  return true;
}

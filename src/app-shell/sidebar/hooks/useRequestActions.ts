import { useNavigate } from "@tanstack/react-router";

import type { Result } from "../../../lib/ipc/result";
import { askConfirm, askName } from "../../../components/dialog/dialogs";
import { showFailure, useToasts } from "../../../components/toast/toast";
import { addRequestToPipeline, pipelinesPath } from "../../../modules/pipelines/pipelines";
import { refreshCurrentProjectRole, useCanEdit, useCurrentProject, viewerTooltip } from "../../../modules/project/project";
import {
  openSavedRequest,
  requestController,
  requestPath,
  useRequestTabs,
  type SavedRequest,
} from "../../../modules/requests/requests";

function report(result: Result<unknown>) {
  if (result.ok) return;
  if (result.failure.kind === "permission") void refreshCurrentProjectRole();
  showFailure(result.failure);
}

/** Sidebar actions on saved requests: open, new tab, rename, duplicate, delete. */
export function useRequestActions() {
  const canEdit = useCanEdit();
  const projectId = useCurrentProject().data?.id;
  const navigate = useNavigate();
  const show = () => void navigate({ to: requestPath });

  const allowed = (): boolean => {
    if (canEdit) return true;
    useToasts.getState().show(viewerTooltip);
    return false;
  };
  return {
    open(request: SavedRequest) {
      openSavedRequest(request);
      show();
    },

    openNew(collectionId?: string, kind: "http" | "graphql" = "http") {
      useRequestTabs.getState().openNew(collectionId, kind);
      show();
    },

    addToPipeline(request: SavedRequest) {
      if (!allowed() || !projectId) return;
      addRequestToPipeline(request, projectId);
      void navigate({ to: pipelinesPath });
    },

    async rename(request: SavedRequest) {
      if (!allowed() || !projectId) return;
      const name = await askName({
        title: "Rename request",
        confirmLabel: "Rename",
        label: "Request name",
        initialValue: request.name,
      });
      if (name === null || name.trim() === request.name) return;
      report(await requestController.rename(projectId, request.id, name));
    },

    async duplicate(request: SavedRequest) {
      if (!allowed() || !projectId) return;
      report(await requestController.duplicate(projectId, request));
    },

    async remove(request: SavedRequest) {
      if (!allowed() || !projectId) return;
      const confirmed = await askConfirm({
        title: `Delete "${request.name}"?`,
        message: "This request will be deleted.",
        confirmLabel: "Delete",
        destructive: true,
      });
      if (!confirmed) return;
      report(await requestController.delete(projectId, request.id));
    },
  };
}


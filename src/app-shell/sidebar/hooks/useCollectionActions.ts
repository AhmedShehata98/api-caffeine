import { useNavigate } from "@tanstack/react-router";

import type { Result } from "../../../lib/ipc/result";
import { askConfirm, askName } from "../../../components/dialog/dialogs";
import { showFailure, useToasts } from "../../../components/toast/toast";
import { collectionController, type Collection } from "../../../modules/collections/collections";
import { createPipelineFrom, pipelinesPath } from "../../../modules/pipelines/pipelines";
import { refreshCurrentProjectRole, useCanEdit, useCurrentProject, viewerTooltip } from "../../../modules/project/project";

export const collectionPath = (collectionId: string) => ({
  to: "/collections/$collectionId" as const,
  params: { collectionId },
});

function report(result: Result<unknown>) {
  if (result.ok) return;
  // A refused write usually means the role changed: ask again what this user may do.
  if (result.failure.kind === "permission") void refreshCurrentProjectRole();
  showFailure(result.failure);
}

/** Port of `CollectionActions`: ask, write, report. Viewers get a toast instead. */
export function useCollectionActions() {
  const canEdit = useCanEdit();
  const project = useCurrentProject().data;
  const navigate = useNavigate();

  const allowed = (): boolean => {
    if (canEdit) return true;
    useToasts.getState().show(viewerTooltip);
    return false;
  };
  return {
    async create() {
      if (!allowed() || !project) return;
      const name = await askName({ title: "New collection", confirmLabel: "Create", label: "Collection name" });
      if (name === null) return;
      report(await collectionController.create(project.id, name));
    },

    createPipeline(collection: Collection) {
      if (!allowed()) return;
      createPipelineFrom(collection);
      void navigate({ to: pipelinesPath });
    },

    async rename(collection: Collection) {
      if (!allowed()) return;
      const name = await askName({
        title: "Rename collection",
        confirmLabel: "Rename",
        label: "Collection name",
        initialValue: collection.name,
      });
      if (name === null || name.trim() === collection.name) return;
      report(await collectionController.rename(collection, name));
    },

    async duplicate(collection: Collection) {
      if (!allowed()) return;
      report(await collectionController.duplicate(collection));
    },

    /** True when the collection was deleted. */
    async remove(collection: Collection, requestCount: number): Promise<boolean> {
      if (!allowed()) return false;
      const confirmed = await askConfirm({
        title: `Delete "${collection.name}"?`,
        message:
          requestCount === 0
            ? "This collection will be deleted."
            : `This collection and its ${requestCount} ${requestCount === 1 ? "request" : "requests"} will be deleted.`,
        confirmLabel: "Delete",
        destructive: true,
      });
      if (!confirmed) return false;
      const result = await collectionController.delete(collection);
      report(result);
      return result.ok;
    },

    open(collection: Collection) {
      void navigate(collectionPath(collection.id));
    },
  };
}

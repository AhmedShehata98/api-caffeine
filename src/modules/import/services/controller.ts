import { unexpectedFailure, validationFailure } from "../../../lib/failure";
import { parseCurlCommand, pickPostmanCollection } from "../../../lib/ipc/import";
import { fail, ok, type Result } from "../../../lib/ipc/result";
import { collectionController } from "../../collections/collections";
import { requestController, useRequestTabs } from "../../requests/requests";

/** Shown to the user once an import is done. */
export interface ImportSummary {
  importedCount: number;
  skipped: string[];
  /** Set when a collection was created. */
  collectionName: string | null;
}

/** Port of `ImportActions`: parse in Rust, then store through the `requests` and `collections` modules. */
export const importActions = {
  /** Opens the command as a new, unsaved tab. */
  async importCurl(command: string): Promise<Result<ImportSummary>> {
    const parsed = await parseCurlCommand(command);
    if (!parsed.ok) return parsed;
    const request = parsed.value.requests[0];
    if (!request) return fail(unexpectedFailure());
    useRequestTabs.getState().openDraft(request.draft, request.name);
    return ok({ importedCount: 1, skipped: parsed.value.skipped, collectionName: null });
  },

  /** Asks for a file, then creates a collection with its requests. `null` when the user cancels. */
  async importPostman(projectId: string): Promise<Result<ImportSummary | null>> {
    const picked = await pickPostmanCollection();
    if (!picked.ok) return picked;
    const parsed = picked.value;
    if (parsed === null) return ok(null);
    if (parsed.requests.length === 0) {
      return fail(validationFailure("The collection has no requests to import."));
    }
    const created = await collectionController.create(projectId, parsed.name);
    if (!created.ok) return created;
    const saved = await requestController.createMany(
      projectId,
      created.value.id,
      parsed.requests.map((r) => ({ name: r.name, draft: r.draft })),
    );
    if (!saved.ok) return saved;
    return ok({
      importedCount: parsed.requests.length,
      skipped: parsed.skipped,
      collectionName: created.value.name,
    });
  },
};

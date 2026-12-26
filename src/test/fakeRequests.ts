import { conflictFailure } from "../lib/failure";
import { fail, ok } from "../lib/ipc/result";
import type { HttpRequestDraft, SavedRequest } from "../modules/requests/services/models";
import type { SavedRequestRepository } from "../modules/requests/services/repository";

/** An in-memory repository that records what the service asked for. */
export function memoryRequests(initial: SavedRequest[] = []) {
  const rows = [...initial];
  const calls: string[] = [];
  let next = rows.length;
  const repo: SavedRequestRepository = {
    listByCollections: async (ids, requestId) => {
      calls.push(`list ${ids.join(",")}${requestId ? ` id=${requestId}` : ""}`);
      return ok(rows.filter((r) => ids.includes(r.collectionId) && (requestId === undefined || r.id === requestId)));
    },
    create: async ({ collectionId, name, position, draft }) => {
      calls.push(`create ${name} @${position}`);
      next += 1;
      const created: SavedRequest = { id: `r${next}`, collectionId, name, position, draft, version: 1 };
      rows.push(created);
      return ok(created);
    },
    update: async (id, { name, draft, expectedVersion }) => {
      calls.push(`update ${id} v${expectedVersion}`);
      const index = rows.findIndex((r) => r.id === id);
      const current = rows[index];
      if (!current) return fail({ kind: "storage", message: "Request not found." });
      if (expectedVersion !== undefined && expectedVersion !== current.version) return fail(conflictFailure());
      rows[index] = { ...current, name, draft, version: current.version + 1 };
      return ok(rows[index]);
    },
    rename: async (id, name) => {
      calls.push(`rename ${id}`);
      const index = rows.findIndex((r) => r.id === id);
      const current = rows[index];
      if (!current) return fail({ kind: "storage", message: "Request not found." });
      rows[index] = { ...current, name, version: current.version + 1 };
      return ok(rows[index]);
    },
    delete: async (id) => {
      calls.push(`delete ${id}`);
      rows.splice(
        rows.findIndex((r) => r.id === id),
        1,
      );
      return ok(undefined);
    },
  };
  return { repo, calls, rows };
}

export const saved = (id: string, collectionId: string, name: string, draft: HttpRequestDraft, version = 1): SavedRequest => ({
  id,
  collectionId,
  name,
  draft,
  position: 0,
  version,
});

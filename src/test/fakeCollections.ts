import { conflictFailure } from "../lib/failure";
import { fail, ok } from "../lib/ipc/result";
import type { Collection } from "../modules/collections/collections";
import type { CollectionRepository } from "../modules/collections/services/repository";

/** An in-memory repository that records what the service asked for. */
export function memoryCollections(initial: Collection[] = [], projectId = "p") {
  const rows = [...initial];
  const calls: string[] = [];
  const repo: CollectionRepository = {
    list: async () => ok([...rows]),
    create: async ({ projectId: project, name, position }) => {
      calls.push(`create ${name} @${position}`);
      const created = { id: `n${rows.length + 1}`, projectId: project, name, position, version: 1 };
      rows.push(created);
      return ok(created);
    },
    rename: async (id, name, expectedVersion) => {
      calls.push(`rename ${id} v${expectedVersion}`);
      const index = rows.findIndex((c) => c.id === id);
      const current = rows[index];
      if (!current) return fail({ kind: "storage", message: "Collection not found." });
      if (expectedVersion !== undefined && expectedVersion !== current.version) return fail(conflictFailure());
      rows[index] = { ...current, name, version: current.version + 1 };
      return ok(rows[index]);
    },
    delete: async (id) => {
      calls.push(`delete ${id}`);
      rows.splice(rows.findIndex((c) => c.id === id), 1);
      return ok(undefined);
    },
    duplicate: async (id, newName) => {
      calls.push(`duplicate ${id} as ${newName}`);
      const created = { id: `d${rows.length + 1}`, projectId, name: newName, position: rows.length, version: 1 };
      rows.push(created);
      return ok(created);
    },
  };
  return { repo, calls, rows };
}


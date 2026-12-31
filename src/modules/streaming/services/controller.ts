import type { Result } from "../../../lib/ipc/result";
import { removeCachedConnection, upsertCachedConnection } from "./cache";
import { streamCatalog } from "./instance";
import type { StreamConnection } from "./models";

function keep(result: Result<StreamConnection>): Result<StreamConnection> {
  if (result.ok) upsertCachedConnection(result.value);
  return result;
}

/** Actions for the UI: write, then keep the cached list in step. */
export const streamController = {
  create: async (...args: Parameters<typeof streamCatalog.create>) => keep(await streamCatalog.create(...args)),

  save: async (...args: Parameters<typeof streamCatalog.save>) => keep(await streamCatalog.save(...args)),

  rename: async (current: StreamConnection, name: string) => keep(await streamCatalog.rename(current, name)),

  duplicate: async (current: StreamConnection, takenNames: string[]) =>
    keep(await streamCatalog.duplicate(current, crypto.randomUUID(), takenNames)),

  async delete(current: StreamConnection): Promise<Result<void>> {
    const result = await streamCatalog.delete(current);
    if (result.ok) removeCachedConnection(current.projectId, current.id);
    return result;
  },
};

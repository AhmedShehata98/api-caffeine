import type { Result } from "../../../lib/ipc/result";
import { getCollectionService } from "./instance";
import type { Collection } from "./models";
import { cachedCollections, setCachedCollections } from "./cache";

const service = getCollectionService;

/** Port of `CollectionsNotifier`: write, then keep the cached list in step. */
export const collectionController = {
  async create(projectId: string, name: string): Promise<Result<Collection>> {
    const result = await service().create({ projectId, name, existing: cachedCollections(projectId) });
    if (result.ok) setCachedCollections(projectId, [...cachedCollections(projectId), result.value]);
    return result;
  },

  async rename(collection: Collection, name: string): Promise<Result<Collection>> {
    const current = cachedCollections(collection.projectId);
    const version = current.find((c) => c.id === collection.id)?.version;
    const result = await service().rename(collection.id, name, version);
    if (result.ok) {
      setCachedCollections(
        collection.projectId,
        cachedCollections(collection.projectId).map((c) => (c.id === collection.id ? result.value : c)),
      );
    }
    return result;
  },

  async delete(collection: Collection): Promise<Result<void>> {
    const result = await service().delete(collection.id);
    if (result.ok) {
      setCachedCollections(
        collection.projectId,
        cachedCollections(collection.projectId).filter((c) => c.id !== collection.id),
      );
    }
    return result;
  },

  async duplicate(source: Collection): Promise<Result<Collection>> {
    const result = await service().duplicate(source, cachedCollections(source.projectId));
    if (result.ok) setCachedCollections(source.projectId, [...cachedCollections(source.projectId), result.value]);
    return result;
  },
};

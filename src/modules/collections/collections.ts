/** Public interface of the collections module. Other modules import only this file. */
export type { Collection } from "./services/models";
export { applyCollectionChange, cachedCollections } from "./services/cache";
export { useCollections } from "./hooks/useCollections";
export { collectionController } from "./services/controller";
export { getCollectionService } from "./services/instance";

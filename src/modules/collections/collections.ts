/** Public interface of the collections module. Other modules import only this file. */
export type { Collection } from "./services/models";
export { useCollections, applyCollectionChange, cachedCollections } from "./services/cache";
export { collectionController } from "./services/controller";
export { getCollectionService } from "./services/instance";

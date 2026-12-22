/** Public interface of the collections module. Other modules import only this file. */
export type { Collection } from "./models";
export { useCollections, applyCollectionChange, cachedCollections } from "./queries";
export { collectionController } from "./controller";
export { getCollectionService } from "./instance";

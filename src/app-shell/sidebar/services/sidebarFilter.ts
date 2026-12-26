import type { Collection } from "../../../modules/collections/collections";
import type { SavedRequest } from "../../../modules/requests/requests";

export interface SidebarGroup {
  collection: Collection;
  requests: SavedRequest[];
}

/**
 * Collections that match the query by name keep all their requests; others show
 * only requests whose name or URL match. Port of `filterSidebar`.
 */
export function filterSidebar(
  collections: Collection[],
  requests: SavedRequest[],
  query: string,
): SidebarGroup[] {
  const needle = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(needle);
  const groups: SidebarGroup[] = [];
  for (const collection of collections) {
    const own = requests.filter((r) => r.collectionId === collection.id);
    if (needle === "" || matches(collection.name)) {
      groups.push({ collection, requests: own });
      continue;
    }
    const hits = own.filter((r) => matches(r.name) || matches(r.draft.url));
    if (hits.length > 0) groups.push({ collection, requests: hits });
  }
  return groups;
}

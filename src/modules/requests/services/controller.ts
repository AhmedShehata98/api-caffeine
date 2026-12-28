import { fail, ok, type Result } from "../../../lib/ipc/result";
import { storageFailure, validationFailure } from "../../../lib/failure";
import { collectionController } from "../../collections/collections";
import { getSavedRequestService } from "./instance";
import type { HttpRequestDraft, SavedRequest } from "./models";
import { cachedRequests, setCachedRequests, upsertCachedRequest } from "./cache";
import { useRequestTabs } from "../store/tabs";
import { paramsFromUrl } from "./urlParamsSync";

const service = getSavedRequestService;
const tabs = () => useRequestTabs.getState();
const tabById = (id: string) => tabs().tabs.find((t) => t.id === id);

const closedTab = () => fail(validationFailure("This tab was closed."));

/** Port of `SavedRequestsNotifier`: write, then keep the cached list and the tabs in step. */
export const requestController = {
  /**
   * Saves a tab. A tab already saved is updated if nobody else changed it since it was opened
   * (a newer version is a `conflict`); `overwrite` takes the latest version first and saves on top.
   * A new request needs `collectionId`.
   */
  async saveTab(
    projectId: string,
    tabId: string,
    options: { collectionId?: string; name?: string; overwrite?: boolean } = {},
  ): Promise<Result<SavedRequest>> {
    const tab = tabById(tabId);
    if (!tab) return closedTab();
    let result: Result<SavedRequest>;
    if (tab.savedRequestId !== null) {
      let expected = tab.savedVersion;
      if (options.overwrite) {
        const latest = await requestController.latest(tab.savedRequestId, tab.collectionId);
        if (!latest.ok) return latest;
        expected = latest.value.version;
      }
      result = await service().update(tab.savedRequestId, {
        name: options.name ?? tab.name,
        draft: tab.draft,
        expectedVersion: expected,
      });
    } else if (options.collectionId === undefined) {
      return fail(validationFailure("Choose a collection to save in."));
    } else {
      result = await service().create({
        collectionId: options.collectionId,
        name: options.name ?? tab.name,
        draft: tab.draft,
        existing: cachedRequests(projectId),
      });
    }
    if (result.ok) {
      upsertCachedRequest(projectId, result.value);
      tabs().markSaved(tabId, result.value);
    }
    return result;
  },

  /** Drops the tab's edits and shows what is stored now. */
  async reloadTab(projectId: string, tabId: string): Promise<Result<SavedRequest>> {
    const tab = tabById(tabId);
    if (!tab || tab.savedRequestId === null) return closedTab();
    const latest = await requestController.latest(tab.savedRequestId, tab.collectionId);
    if (latest.ok) {
      upsertCachedRequest(projectId, latest.value);
      tabs().resetToSaved(tabId, latest.value);
    }
    return latest;
  },

  async latest(id: string, collectionId: string | null): Promise<Result<SavedRequest>> {
    const result = await service().latest(id, collectionId);
    if (!result.ok) return result;
    const first = result.value[0];
    return first ? ok(first) : fail(storageFailure("This request was deleted by someone else."));
  },

  async saveTabInNewCollection(
    projectId: string,
    tabId: string,
    input: { collectionName: string; name: string },
  ): Promise<Result<SavedRequest>> {
    const created = await collectionController.create(projectId, input.collectionName);
    if (!created.ok) return created;
    return requestController.saveTab(projectId, tabId, { collectionId: created.value.id, name: input.name });
  },

  /** Saves several drafts into a collection, stopping at the first failure. */
  async createMany(
    projectId: string,
    collectionId: string,
    items: { name: string; draft: HttpRequestDraft }[],
  ): Promise<Result<SavedRequest[]>> {
    const created: SavedRequest[] = [];
    for (const item of items) {
      const result = await service().create({
        collectionId,
        name: item.name,
        draft: { ...item.draft, params: paramsFromUrl(item.draft.url, item.draft.params) },
        existing: cachedRequests(projectId),
      });
      if (!result.ok) return result;
      upsertCachedRequest(projectId, result.value);
      created.push(result.value);
    }
    return ok(created);
  },

  async rename(projectId: string, id: string, name: string): Promise<Result<SavedRequest>> {
    const result = await service().rename(id, name);
    if (result.ok) upsertCachedRequest(projectId, result.value);
    return result;
  },

  async duplicate(projectId: string, source: SavedRequest): Promise<Result<SavedRequest>> {
    const result = await service().duplicate(source, cachedRequests(projectId));
    if (result.ok) upsertCachedRequest(projectId, result.value);
    return result;
  },

  async delete(projectId: string, id: string): Promise<Result<void>> {
    const result = await service().delete(id);
    if (result.ok) {
      // Before the list changes: reconciling would detach the tab instead of closing it.
      tabs().closeDeletedRequest(id);
      setCachedRequests(
        projectId,
        cachedRequests(projectId).filter((r) => r.id !== id),
      );
    }
    return result;
  },
};

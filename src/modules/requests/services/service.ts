import { fail, type Result } from "../../../lib/ipc/result";
import { nextCopyName, validateName } from "../../../lib/names";
import type { HttpRequestDraft, SavedRequest } from "./models";
import type { SavedRequestRepository } from "./repository";

const label = "Request name";

const nextPosition = (existing: SavedRequest[], collectionId: string): number => {
  const positions = existing.filter((r) => r.collectionId === collectionId).map((r) => r.position);
  return positions.length === 0 ? 0 : Math.max(...positions) + 1;
};

/** Port of `SavedRequestService`. */
export class SavedRequestService {
  constructor(private readonly repository: SavedRequestRepository) {}

  list(collectionIds: string[]) {
    return this.repository.listByCollections(collectionIds);
  }

  listByCollections(collectionIds: string[], requestId?: string) {
    return this.repository.listByCollections(collectionIds, requestId);
  }

  latest(id: string, collectionId: string | null) {
    return this.repository.listByCollections(collectionId === null ? [] : [collectionId], id);
  }

  create(input: {
    collectionId: string;
    name: string;
    draft: HttpRequestDraft;
    existing: SavedRequest[];
  }): Promise<Result<SavedRequest>> {
    const valid = validateName(input.name, label);
    if (valid.failure) return Promise.resolve(fail(valid.failure));
    return this.repository.create({
      collectionId: input.collectionId,
      name: valid.name,
      position: nextPosition(input.existing, input.collectionId),
      draft: input.draft,
    });
  }

  update(
    id: string,
    input: { name: string; draft: HttpRequestDraft; expectedVersion?: number },
  ): Promise<Result<SavedRequest>> {
    const valid = validateName(input.name, label);
    if (valid.failure) return Promise.resolve(fail(valid.failure));
    return this.repository.update(id, { ...input, name: valid.name });
  }

  rename(id: string, name: string): Promise<Result<SavedRequest>> {
    const valid = validateName(name, label);
    if (valid.failure) return Promise.resolve(fail(valid.failure));
    return this.repository.rename(id, valid.name);
  }

  delete(id: string) {
    return this.repository.delete(id);
  }

  duplicate(source: SavedRequest, existing: SavedRequest[]): Promise<Result<SavedRequest>> {
    const siblings = existing.filter((r) => r.collectionId === source.collectionId);
    return this.repository.create({
      collectionId: source.collectionId,
      name: nextCopyName(
        source.name,
        siblings.map((r) => r.name),
      ),
      position: nextPosition(existing, source.collectionId),
      draft: source.draft,
    });
  }
}

import type { Result } from "../../../lib/ipc/result";
import type { HttpRequestDraft, SavedRequest } from "./models";

/** Port of `SavedRequestRepository`. */
export interface SavedRequestRepository {
  /** `requestId` narrows the list to one request (to read the latest version of it). */
  listByCollections: (collectionIds: string[], requestId?: string) => Promise<Result<SavedRequest[]>>;
  create: (input: {
    collectionId: string;
    name: string;
    position: number;
    draft: HttpRequestDraft;
  }) => Promise<Result<SavedRequest>>;
  /** With `expectedVersion`, a newer row in the database is a conflict. */
  update: (
    id: string,
    input: { name: string; draft: HttpRequestDraft; expectedVersion?: number },
  ) => Promise<Result<SavedRequest>>;
  rename: (id: string, name: string) => Promise<Result<SavedRequest>>;
  delete: (id: string) => Promise<Result<void>>;
}

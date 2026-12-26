import type { Result } from "../../../lib/ipc/result";
import type { Collection } from "./models";

/** Port of `CollectionRepository`. */
export interface CollectionRepository {
  list: (projectId: string) => Promise<Result<Collection[]>>;
  create: (input: { projectId: string; name: string; position: number }) => Promise<Result<Collection>>;
  /** With `expectedVersion`, a newer row in the database is a conflict. */
  rename: (id: string, name: string, expectedVersion?: number) => Promise<Result<Collection>>;
  delete: (id: string) => Promise<Result<void>>;
  duplicate: (id: string, newName: string) => Promise<Result<Collection>>;
}

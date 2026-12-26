import { fail, type Result } from "../../../lib/ipc/result";
import { nextCopyName, validateName } from "../../../lib/names";
import type { Collection } from "./models";
import type { CollectionRepository } from "./repository";

const label = "Collection name";

/** Port of `CollectionService`. */
export class CollectionService {
  constructor(private readonly repository: CollectionRepository) {}

  list(projectId: string) {
    return this.repository.list(projectId);
  }

  create(input: { projectId: string; name: string; existing: Collection[] }): Promise<Result<Collection>> {
    const valid = validateName(input.name, label);
    if (valid.failure) return Promise.resolve(fail(valid.failure));
    const position = input.existing.length === 0 ? 0 : Math.max(...input.existing.map((c) => c.position)) + 1;
    return this.repository.create({ projectId: input.projectId, name: valid.name, position });
  }

  rename(id: string, name: string, expectedVersion?: number): Promise<Result<Collection>> {
    const valid = validateName(name, label);
    if (valid.failure) return Promise.resolve(fail(valid.failure));
    return this.repository.rename(id, valid.name, expectedVersion);
  }

  delete(id: string) {
    return this.repository.delete(id);
  }

  duplicate(source: Collection, existing: Collection[]): Promise<Result<Collection>> {
    return this.repository.duplicate(
      source.id,
      nextCopyName(
        source.name,
        existing.map((c) => c.name),
      ),
    );
  }
}

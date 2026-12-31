import { storageFailure, validationFailure } from "../../../lib/failure";
import { fail, ok, type Result } from "../../../lib/ipc/result";
import { nextCopyName, validateName } from "../../../lib/names";
import { originKey, originOf } from "./llm/origin";
import {
  isVariableReference,
  placeholders,
  secretFields,
  type ConnectionDraft,
  type StreamConnection,
} from "./models";
import type { NewConnection, StreamConnectionRepository } from "./repository";

type Secrets = Record<string, string>;

/** Device values of one connection, in Rust. */
export interface SecretsPort {
  read: (projectId: string, connectionId: string) => Promise<Result<Secrets>>;
  write: (projectId: string, connectionId: string, values: Secrets) => Promise<Result<void>>;
}

const loginInAddress = /^([a-z][a-z0-9+.-]*:\/\/)?[^/?#]*@/i;

/**
 * Checks a draft and splits it: the database gets `draft`, the device keeps `local`.
 * `missing` are the keys that had no value on this device when the form opened;
 * one that is still empty stays listed and keeps whatever the device holds now.
 */
export function prepareSave(
  input: ConnectionDraft,
  old: Secrets,
  missing: readonly string[],
): Result<{ draft: ConnectionDraft; local: Secrets }> {
  const name = validateName(input.name);
  if (name.failure) return fail(name.failure);
  const url = input.request.url.trim();
  if (loginInAddress.test(url)) {
    return fail(validationFailure("Remove the user name and password from the address. Use Auth instead."));
  }

  const fields = secretFields(input);
  const local: Secrets = {};
  const keys: string[] = [];
  for (const { key, value } of fields) {
    if (fields.filter((field) => field.key === key).length > 1) {
      const header = key.startsWith("header.");
      const field = header ? key.slice("header.".length) : key.slice(key.lastIndexOf(".") + 1);
      const what = header ? "secret header" : "secret variable";
      return fail(validationFailure(`The ${what} "${field}" appears twice. Keep one of them.`));
    }
    const kept = old[key];
    if (value !== "") {
      keys.push(key);
      if (!isVariableReference(value)) local[key] = value;
    } else if (missing.includes(key)) {
      keys.push(key);
      if (kept !== undefined) local[key] = kept;
    }
  }
  // The key of a chat belongs to the address it was typed for.
  if (input.llm && keys.length > 0) {
    const typed = fields.some((field) => field.value !== "" && !isVariableReference(field.value));
    // A key that was only carried over keeps the address it came with.
    const origin = typed ? originOf(url) : old[originKey];
    if (origin !== undefined && Object.keys(local).length > 0) local[originKey] = origin;
  }
  const draft = placeholders({ ...input, name: name.name, request: { ...input.request, url }, secretKeys: keys });
  return ok({ draft, local });
}

/**
 * Catalog writes: the database gets placeholders, the device keeps the values.
 * Changes run one at a time.
 */
export class StreamCatalogService {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly repository: () => StreamConnectionRepository,
    private readonly secrets: SecretsPort,
  ) {}

  private run<T>(operation: () => Promise<Result<T>>): Promise<Result<T>> {
    const result = this.queue.then(operation);
    this.queue = result.catch(() => undefined);
    return result;
  }

  create(connection: NewConnection): Promise<Result<StreamConnection>> {
    return this.run(async () => {
      const prepared = prepareSave(connection.draft, {}, []);
      if (!prepared.ok) return prepared;
      return this.add({ ...connection, draft: prepared.value.draft }, prepared.value.local);
    });
  }

  private async add(connection: NewConnection, local: Secrets): Promise<Result<StreamConnection>> {
    const created = await this.repository().create(connection);
    if (!created.ok || Object.keys(local).length === 0) return created;
    const saved = await this.secrets.write(connection.projectId, connection.id, local);
    if (saved.ok) return created;
    const rollback = await this.repository().delete(connection.projectId, connection.id);
    return rollback.ok
      ? saved
      : fail(storageFailure("The connection was saved, but its secrets could not be kept on this device."));
  }

  save(input: {
    current: StreamConnection;
    draft: ConnectionDraft;
    missingSecretKeys: readonly string[];
    expectedVersion?: number;
  }): Promise<Result<StreamConnection>> {
    const { current } = input;
    return this.run(async () => {
      if (!current.editable) {
        return fail(validationFailure("A newer version of the app saved this connection. Update to change it."));
      }
      const old = await this.read(current);
      if (!old.ok) return old;
      const prepared = prepareSave(input.draft, old.value, input.missingSecretKeys);
      if (!prepared.ok) return prepared;
      const { draft, local } = prepared.value;
      // Database first: a failed remote save cannot overwrite device values.
      const saved = await this.repository().update(current, draft, input.expectedVersion);
      if (!saved.ok) return saved;
      if (current.draft.secretKeys.length > 0 || draft.secretKeys.length > 0) {
        const stored = await this.secrets.write(current.projectId, current.id, local);
        if (!stored.ok) {
          return fail(storageFailure("The connection was saved, but its secrets on this device could not be updated."));
        }
      }
      return saved;
    });
  }

  rename(current: StreamConnection, name: string): Promise<Result<StreamConnection>> {
    return this.run(async () => {
      const valid = validateName(name);
      return valid.failure ? fail(valid.failure) : this.repository().rename(current, valid.name);
    });
  }

  /** A copy under a new id, with the values this device holds. */
  duplicate(current: StreamConnection, id: string, takenNames: string[]): Promise<Result<StreamConnection>> {
    return this.run(async () => {
      if (!current.editable) return fail(validationFailure("This connection cannot be copied by this version."));
      const old = await this.read(current);
      if (!old.ok) return old;
      const draft = { ...current.draft, name: nextCopyName(current.draft.name, takenNames) };
      return this.add({ id, projectId: current.projectId, protocol: current.protocol, draft }, old.value);
    });
  }

  delete(current: StreamConnection): Promise<Result<void>> {
    return this.run(async () => {
      const old = await this.read(current);
      if (!old.ok) return old;
      // Device cleanup first keeps a failed cleanup retryable from the list.
      if (current.draft.secretKeys.length > 0) {
        const cleared = await this.secrets.write(current.projectId, current.id, {});
        if (!cleared.ok) return cleared;
      }
      const deleted = await this.repository().delete(current.projectId, current.id);
      if (!deleted.ok && Object.keys(old.value).length > 0) {
        const restored = await this.secrets.write(current.projectId, current.id, old.value);
        if (!restored.ok) return restored;
      }
      return deleted;
    });
  }

  private read(connection: StreamConnection): Promise<Result<Secrets>> {
    return connection.draft.secretKeys.length === 0
      ? Promise.resolve(ok({}))
      : this.secrets.read(connection.projectId, connection.id);
  }
}

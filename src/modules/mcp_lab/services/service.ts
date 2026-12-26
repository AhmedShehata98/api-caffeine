import { storageFailure, validationFailure } from "../../../lib/failure";
import { readMcpSecrets, validateMcpServer, writeMcpSecrets, type McpServerDraft } from "../../../lib/ipc/mcp";
import { fail, ok, type Result } from "../../../lib/ipc/result";
import { placeholders, type McpServer } from "./models";
import type { McpServerRepository } from "./repository";

type Secrets = Record<string, string>;

function valueOf(draft: McpServerDraft, key: string): string {
  return (key.startsWith("env.") ? draft.env[key.slice(4)] : draft.headers[key.slice(7)]) ?? "";
}

/**
 * The values to keep on this device. A value that was missing when the form
 * opened and is still empty keeps whatever the device holds now.
 */
function extract(draft: McpServerDraft, old: Secrets, missing: string[]): Secrets {
  const local: Secrets = {};
  for (const key of draft.secretKeys) {
    const value = valueOf(draft, key);
    const kept = old[key];
    if (value !== "") local[key] = value;
    else if (missing.includes(key) && kept !== undefined) local[key] = kept;
  }
  return local;
}

/**
 * Catalog writes: the database gets placeholders, the device keeps the values.
 * Port of `McpCatalogService`. Changes run one at a time.
 */
export class McpCatalogService {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly repository: () => McpServerRepository) {}

  private run<T>(operation: () => Promise<Result<T>>): Promise<Result<T>> {
    const result = this.queue.then(operation);
    this.queue = result.catch(() => undefined);
    return result;
  }

  create(projectId: string, draft: McpServerDraft, confirmedPlaintextHeaders: string[]): Promise<Result<McpServer>> {
    return this.run(async () => {
      const valid = await validateMcpServer(draft, confirmedPlaintextHeaders);
      if (!valid.ok) return valid;
      const local = extract(valid.value, {}, []);
      const created = await this.repository().create(projectId, placeholders(valid.value));
      if (!created.ok || Object.keys(local).length === 0) return created;
      const saved = await writeMcpSecrets(projectId, created.value.id, local);
      if (saved.ok) return created;
      const rollback = await this.repository().delete(projectId, created.value.id);
      return rollback.ok
        ? saved
        : fail(
            storageFailure(
              "Server settings were saved, but device secrets could not be saved. Reload before retrying.",
            ),
          );
    });
  }

  update(input: {
    projectId: string;
    serverId: string;
    draft: McpServerDraft;
    missingSecretKeys: string[];
    confirmedPlaintextHeaders: string[];
  }): Promise<Result<McpServer>> {
    return this.run(async () => {
      const valid = await validateMcpServer(input.draft, input.confirmedPlaintextHeaders);
      if (!valid.ok) return valid;
      const found = await this.find(input.projectId, input.serverId);
      if (!found.ok) return found;
      const current = found.value;
      const old = await this.read(current);
      if (!old.ok) return old;
      const local = extract(valid.value, old.value, input.missingSecretKeys);
      // Database first: a failed remote save cannot overwrite device values.
      const saved = await this.repository().update(current, placeholders(valid.value));
      if (!saved.ok) return saved;
      if (current.draft.secretKeys.length > 0 || valid.value.secretKeys.length > 0) {
        const stored = await writeMcpSecrets(input.projectId, input.serverId, local);
        if (!stored.ok) {
          return fail(
            storageFailure(
              "Server settings were saved, but device secrets could not be updated. Reload before reconnecting.",
            ),
          );
        }
      }
      return saved;
    });
  }

  delete(projectId: string, serverId: string): Promise<Result<void>> {
    return this.run(async () => {
      const found = await this.find(projectId, serverId);
      if (!found.ok) return found;
      const old = await this.read(found.value);
      if (!old.ok) return old;
      // Device cleanup first keeps a failed cleanup retryable from the list.
      if (found.value.draft.secretKeys.length > 0) {
        const cleared = await writeMcpSecrets(projectId, serverId, {});
        if (!cleared.ok) return cleared;
      }
      const deleted = await this.repository().delete(projectId, serverId);
      if (!deleted.ok && Object.keys(old.value).length > 0) {
        const restored = await writeMcpSecrets(projectId, serverId, old.value);
        if (!restored.ok) return restored;
      }
      return deleted;
    });
  }

  private async find(projectId: string, serverId: string): Promise<Result<McpServer>> {
    const rows = await this.repository().list(projectId);
    if (!rows.ok) return rows;
    const server = rows.value.find((s) => s.id === serverId && s.projectId === projectId);
    return server ? ok(server) : fail(validationFailure("Server is no longer available in this project."));
  }

  private read(server: McpServer): Promise<Result<Secrets>> {
    return server.draft.secretKeys.length === 0
      ? Promise.resolve(ok({}))
      : readMcpSecrets(server.projectId, server.id);
  }
}

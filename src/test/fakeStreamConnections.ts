import { conflictFailure, storageFailure } from "../lib/failure";
import { fail, ok, type Result } from "../lib/ipc/result";
import { toConnection, toRow, type StreamConnection } from "../modules/streaming/services/models";
import type { StreamConnectionRepository } from "../modules/streaming/services/repository";
import type { SecretsPort } from "../modules/streaming/services/service";

/** What the database and this device hold, for tests of streaming connections. */
export class FakeStreamWorld {
  /** Rows as the database stores them. */
  rows: Record<string, unknown>[] = [];
  device = new Map<string, Record<string, string>>();
  failure: string | null = null;
  secretFailure: string | null = null;

  private guard<T>(operation: () => T): Result<T> {
    return this.failure ? fail(storageFailure(this.failure)) : ok(operation());
  }

  private change(current: StreamConnection, values: Record<string, unknown>, expected?: number) {
    const index = this.rows.findIndex((r) => r["id"] === current.id && r["project_id"] === current.projectId);
    const row = this.rows[index];
    if (!row || (expected !== undefined && row["version"] !== expected)) {
      return Promise.resolve(fail(expected === undefined ? storageFailure("Connection not found.") : conflictFailure()));
    }
    return Promise.resolve(
      this.guard(() => {
        const next = { ...row, ...values, version: Number(row["version"]) + 1 };
        this.rows[index] = next;
        return toConnection(next);
      }),
    );
  }

  repository: StreamConnectionRepository = {
    list: async (projectId) => this.guard(() => this.rows.filter((r) => r["project_id"] === projectId).map(toConnection)),
    create: async ({ id, projectId, protocol, draft }) =>
      this.guard(() => {
        const row = { ...toRow(draft), id, project_id: projectId, protocol, version: 1 };
        this.rows.push(row);
        return toConnection(row);
      }),
    update: (current, draft, expectedVersion) => this.change(current, toRow(draft), expectedVersion),
    rename: (current, name) => this.change(current, { name }),
    delete: async (projectId, id) =>
      this.guard(() => {
        this.rows = this.rows.filter((r) => !(r["id"] === id && r["project_id"] === projectId));
      }),
  };

  secrets: SecretsPort = {
    read: async (_, id) => ok({ ...this.device.get(id) }),
    write: async (_, id, values) => {
      if (this.secretFailure) return fail(storageFailure(this.secretFailure));
      if (Object.keys(values).length === 0) this.device.delete(id);
      else this.device.set(id, { ...values });
      return ok(undefined);
    },
  };
}

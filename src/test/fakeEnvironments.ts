import { fail, ok, type Result } from "../lib/ipc/result";
import { conflictFailure, storageFailure } from "../lib/failure";
import type { Environment, EnvironmentVariable } from "../modules/environments/services/models";
import type { EnvironmentRepository } from "../modules/environments/services/repository";
import type { SecretsPort } from "../modules/environments/services/service";

/** What the database and this device hold, for tests of the environment service. */
export class FakeEnvironmentWorld {
  environments: Environment[];
  /** Raw device entries by environment id, as Rust stores them (a JSON text). */
  device = new Map<string, string>();
  secretFailure: string | null = null;
  failure: string | null = null;
  nextId = 1;

  constructor(environments: Environment[] = []) {
    this.environments = environments;
  }

  repository: EnvironmentRepository = {
    list: async (projectId) => this.guard(() => this.environments.filter((e) => e.projectId === projectId)),
    create: async ({ projectId, name }) =>
      this.guard(() => {
        const created: Environment = {
          id: `env-${this.nextId++}`,
          projectId,
          name,
          isProduction: false,
          version: 1,
          variables: [],
        };
        this.environments.push(created);
        return created;
      }),
    rename: async (id, name, expectedVersion) => this.change(id, expectedVersion, (e) => ({ ...e, name })),
    setProduction: async (id, isProduction, expectedVersion) =>
      this.change(id, expectedVersion, (e) => ({ ...e, isProduction })),
    saveVariables: async (id, variables) =>
      // Like the real column: device-only fields are dropped.
      this.change(id, undefined, (e) => ({
        ...e,
        variables: variables.map((v: EnvironmentVariable) => ({ ...v, missingOnDevice: false })),
      })),
    delete: async (id) =>
      this.guard(() => {
        this.environments = this.environments.filter((e) => e.id !== id);
      }),
  };

  /** Same rules as the Rust commands: unreadable text fails, an empty map clears quietly. */
  secrets: SecretsPort = {
    get: async (id) => {
      if (this.secretFailure) return fail(storageFailure(this.secretFailure));
      const raw = this.device.get(id);
      if (raw === undefined) return ok({});
      try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
          const entries = Object.entries(parsed);
          if (entries.every((e): e is [string, string] => typeof e[1] === "string")) return ok(Object.fromEntries(entries));
        }
      } catch {
        // falls through to the failure below
      }
      return fail(storageFailure("Secret values saved on this device are unreadable."));
    },
    set: async (id, values) => {
      if (Object.keys(values).length === 0) {
        if (!this.secretFailure) this.device.delete(id);
        return ok(undefined);
      }
      if (this.secretFailure) return fail(storageFailure(this.secretFailure));
      this.device.set(id, JSON.stringify(values));
      return ok(undefined);
    },
    remove: async (id) => {
      if (this.secretFailure) return fail(storageFailure(this.secretFailure));
      this.device.delete(id);
      return ok(undefined);
    },
  };

  private guard<T>(run: () => T): Result<T> {
    if (this.failure) return fail(storageFailure(this.failure));
    return ok(run());
  }

  private change(id: string, expectedVersion: number | undefined, update: (e: Environment) => Environment): Result<Environment> {
    if (this.failure) return fail(storageFailure(this.failure));
    const index = this.environments.findIndex((e) => e.id === id);
    const current = this.environments[index];
    if (!current) return fail(storageFailure("Environment not found."));
    if (expectedVersion !== undefined && expectedVersion !== current.version) return fail(conflictFailure());
    const next = { ...update(current), version: current.version + 1 };
    this.environments[index] = next;
    return ok(next);
  }
}

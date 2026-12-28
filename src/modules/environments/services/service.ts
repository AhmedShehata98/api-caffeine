import { fail, ok, type Result } from "../../../lib/ipc/result";
import {
  getEnvironmentSecrets,
  removeEnvironmentSecrets,
  setEnvironmentSecrets,
} from "../../../lib/ipc/secrets";
import { validationFailure } from "../../../lib/failure";
import { validateName } from "../../../lib/names";
import type { Environment, EnvironmentVariable } from "./models";
import type { EnvironmentRepository } from "./repository";

/** Where secret values live: this device, behind Rust. */
export interface SecretsPort {
  get: (environmentId: string) => Promise<Result<Record<string, string>>>;
  /** An empty object clears the entry. */
  set: (environmentId: string, values: Record<string, string>) => Promise<Result<void>>;
  remove: (environmentId: string) => Promise<Result<void>>;
}

export const deviceSecrets: SecretsPort = {
  get: getEnvironmentSecrets,
  set: setEnvironmentSecrets,
  remove: removeEnvironmentSecrets,
};

const label = "Environment name";

const placeholders = (variables: EnvironmentVariable[]): EnvironmentVariable[] =>
  variables.map((v) => (v.secret ? { ...v, value: "" } : v));

/** Secrets not on this device show as "not set" and are left out of resolution. */
const merge = (variables: EnvironmentVariable[], local: Record<string, string>): EnvironmentVariable[] =>
  variables.map((v) => {
    if (!v.secret) return v;
    const value = Object.hasOwn(local, v.key) ? local[v.key] : undefined;
    return value === undefined ? { ...v, value: "", missingOnDevice: true } : { ...v, value, missingOnDevice: false };
  });

/** Port of `EnvironmentService`: Supabase holds names and flags, this device holds secret values. */
export class EnvironmentService {
  constructor(
    private readonly repository: EnvironmentRepository,
    private readonly secrets: SecretsPort = deviceSecrets,
  ) {}

  async list(projectId: string): Promise<Result<Environment[]>> {
    const result = await this.repository.list(projectId);
    if (!result.ok) return result;
    const loaded: Environment[] = [];
    for (const environment of result.value) {
      const attached = await this.attachSecrets(environment);
      if (!attached.ok) return attached;
      loaded.push(attached.value);
    }
    return ok(loaded);
  }

  create(input: { projectId: string; name: string }): Promise<Result<Environment>> {
    const valid = validateName(input.name, label);
    if (valid.failure) return Promise.resolve(fail(valid.failure));
    return this.repository.create({ projectId: input.projectId, name: valid.name });
  }

  async rename(id: string, name: string, expectedVersion?: number): Promise<Result<Environment>> {
    const valid = validateName(name, label);
    if (valid.failure) return fail(valid.failure);
    return this.withSecrets(await this.repository.rename(id, valid.name, expectedVersion));
  }

  async setProduction(id: string, isProduction: boolean, expectedVersion?: number): Promise<Result<Environment>> {
    return this.withSecrets(await this.repository.setProduction(id, isProduction, expectedVersion));
  }

  async saveVariables(id: string, variables: EnvironmentVariable[]): Promise<Result<Environment>> {
    const cleaned = variables
      .filter((v) => v.key.trim() !== "" || v.value !== "")
      .map((v) => ({ ...v, key: v.key.trim() }));
    for (const v of cleaned) {
      if (v.key === "" || /[\s{}]/.test(v.key)) {
        return fail(
          validationFailure(
            v.key === "" ? "Every variable needs a name." : `Variable "${v.key}" must not contain spaces or braces.`,
          ),
        );
      }
    }

    // Secrets not set on this device stay unset; there is nothing to keep.
    const local: Record<string, string> = {};
    for (const v of cleaned) if (v.secret && !v.missingOnDevice) local[v.key] = v.value;
    const stored = await this.secrets.set(id, local);
    if (!stored.ok) return stored;

    const saved = await this.repository.saveVariables(id, placeholders(cleaned));
    if (!saved.ok) return saved;
    return ok({ ...saved.value, variables: merge(saved.value.variables, local) });
  }

  async delete(id: string): Promise<Result<void>> {
    const result = await this.repository.delete(id);
    if (!result.ok) return result;
    return this.secrets.remove(id);
  }

  private async withSecrets(result: Result<Environment>): Promise<Result<Environment>> {
    return result.ok ? this.attachSecrets(result.value) : result;
  }

  private async attachSecrets(environment: Environment): Promise<Result<Environment>> {
    const secretVariables = environment.variables.filter((v) => v.secret);
    if (secretVariables.length === 0) return ok(environment);

    const read = await this.secrets.get(environment.id);
    if (!read.ok) return read;
    const local = { ...read.value };

    // A value found in Supabase from an older version moves to the device and is stripped there.
    const plaintext = secretVariables.filter((v) => v.value !== "");
    if (plaintext.length > 0) {
      for (const v of plaintext) if (!Object.hasOwn(local, v.key)) local[v.key] = v.value;
      const stored = await this.secrets.set(environment.id, local);
      if (!stored.ok) return stored;
      const stripped = await this.repository.saveVariables(environment.id, placeholders(environment.variables));
      if (!stripped.ok) return stripped;
    }
    return ok({ ...environment, variables: merge(environment.variables, local) });
  }
}

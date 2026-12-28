import type { Result } from "../../../lib/ipc/result";
import type { Environment, EnvironmentVariable } from "./models";

/** Port of `EnvironmentRepository`. Secret values are placeholders here: they never reach Supabase. */
export interface EnvironmentRepository {
  list: (projectId: string) => Promise<Result<Environment[]>>;
  create: (input: { projectId: string; name: string }) => Promise<Result<Environment>>;
  rename: (id: string, name: string, expectedVersion?: number) => Promise<Result<Environment>>;
  setProduction: (id: string, isProduction: boolean, expectedVersion?: number) => Promise<Result<Environment>>;
  saveVariables: (id: string, variables: EnvironmentVariable[]) => Promise<Result<Environment>>;
  delete: (id: string) => Promise<Result<void>>;
}

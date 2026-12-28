import { optBool, optNumber, optString, reqString, rowsOf, type Row } from "../../../lib/supabase/rows";

export interface EnvironmentVariable {
  /** Null until the row exists in the database. */
  id: string | null;
  key: string;
  value: string;
  secret: boolean;
  enabled: boolean;
  /** A secret whose value is not saved on this device. Never sent to Supabase. */
  missingOnDevice: boolean;
}

export interface Environment {
  id: string;
  projectId: string;
  name: string;
  isProduction: boolean;
  version: number;
  variables: EnvironmentVariable[];
}

export const newVariable = (): EnvironmentVariable => ({
  id: null,
  key: "",
  value: "",
  secret: false,
  enabled: true,
  missingOnDevice: false,
});

/** Name to value for resolution: enabled, set on this device, with a key. Later rows win. */
export function environmentValues(environment: Pick<Environment, "variables">): Map<string, string> {
  const values = new Map<string, string>();
  for (const v of environment.variables) {
    if (v.enabled && !v.missingOnDevice && v.key.trim() !== "") values.set(v.key.trim(), v.value);
  }
  return values;
}

/** Port of `EnvironmentRepositoryImpl._environment`: variables come ordered by `position`. */
export function toEnvironment(row: Row): Environment {
  const vars = rowsOf(row["env_vars"]).toSorted((a, b) => (optNumber(a, "position") ?? 0) - (optNumber(b, "position") ?? 0));
  return {
    id: reqString(row, "id"),
    projectId: reqString(row, "project_id"),
    name: reqString(row, "name"),
    isProduction: optBool(row, "is_production") ?? false,
    version: optNumber(row, "version") ?? 1,
    variables: vars.map((v) => ({
      id: optString(v, "id"),
      key: optString(v, "key") ?? "",
      value: optString(v, "value") ?? "",
      secret: optBool(v, "secret") ?? false,
      enabled: optBool(v, "enabled") ?? true,
      missingOnDevice: false,
    })),
  };
}

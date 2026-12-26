import type { Result } from "../../../lib/ipc/result";
import { discardEnvironmentEdits, useEnvironmentEdits } from "../store/edits";
import { getEnvironmentService } from "./instance";
import type { Environment, EnvironmentVariable } from "./models";
import { cachedEnvironments, setCachedEnvironments } from "./cache";

const service = getEnvironmentService;

const replaceIn = (projectId: string, environment: Environment) =>
  setCachedEnvironments(
    projectId,
    cachedEnvironments(projectId).map((e) => (e.id === environment.id ? environment : e)),
  );

const versionOf = (projectId: string, id: string) => cachedEnvironments(projectId).find((e) => e.id === id)?.version;

/** Port of `EnvironmentsNotifier`: write, then keep the cached list in step. */
export const environmentController = {
  async create(projectId: string, name: string): Promise<Result<Environment>> {
    const result = await service().create({ projectId, name });
    if (result.ok) setCachedEnvironments(projectId, [...cachedEnvironments(projectId), result.value]);
    return result;
  },

  async rename(environment: Environment, name: string): Promise<Result<Environment>> {
    const result = await service().rename(environment.id, name, versionOf(environment.projectId, environment.id));
    if (result.ok) replaceIn(environment.projectId, result.value);
    return result;
  },

  async setProduction(environment: Environment, isProduction: boolean): Promise<Result<Environment>> {
    const result = await service().setProduction(
      environment.id,
      isProduction,
      versionOf(environment.projectId, environment.id),
    );
    if (result.ok) replaceIn(environment.projectId, result.value);
    return result;
  },

  async saveVariables(environment: Environment, variables: EnvironmentVariable[]): Promise<Result<Environment>> {
    const result = await service().saveVariables(environment.id, variables);
    if (result.ok) replaceIn(environment.projectId, result.value);
    return result;
  },

  async delete(environment: Environment): Promise<Result<void>> {
    const result = await service().delete(environment.id);
    if (result.ok) {
      if (useEnvironmentEdits.getState().edits?.environmentId === environment.id) discardEnvironmentEdits();
      setCachedEnvironments(
        environment.projectId,
        cachedEnvironments(environment.projectId).filter((e) => e.id !== environment.id),
      );
    }
    return result;
  },
};

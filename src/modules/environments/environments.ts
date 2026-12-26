/** Public interface of the environments module. Other modules import only this file. */
export { environmentsRoute, environmentsPath } from "./screens/routes";
export type { Environment, EnvironmentVariable } from "./services/models";
export { EnvironmentDropdown } from "./components/EnvironmentDropdown";
export {
  useEnvironments,
  useActiveEnvironment,
  useActiveEnvironmentId,
  activeEnvironmentId,
  selectEnvironment,
  clearEnvironmentSelection,
  useVariableValues,
  useActiveBaseUrl,
  activeEnvironmentSnapshot,
  scheduleEnvironmentRefresh,
} from "./services/cache";
export { discardEnvironmentEdits, unsavedEnvironmentName } from "./store/edits";
export { environmentController } from "./services/controller";
export { getEnvironmentService } from "./services/instance";
export { environmentValues } from "./services/models";
export { applyVariables, resolveVariables, variableNamesIn, noVariables } from "./services/resolver";
export type { VariableValues, ResolvedText } from "./services/resolver";

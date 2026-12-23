/** Public interface of the environments module. Other modules import only this file. */
export { environmentsRoute, environmentsPath } from "./routes";
export type { Environment, EnvironmentVariable } from "./models";
export { EnvironmentDropdown } from "./EnvironmentDropdown";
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
} from "./queries";
export { discardEnvironmentEdits, unsavedEnvironmentName } from "./edits";
export { environmentController } from "./controller";
export { getEnvironmentService } from "./instance";
export { environmentValues } from "./models";
export { applyVariables, resolveVariables, variableNamesIn, noVariables } from "./resolver";
export type { VariableValues, ResolvedText } from "./resolver";

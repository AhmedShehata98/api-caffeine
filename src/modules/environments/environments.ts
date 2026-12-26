/** Public interface of the environments module. Other modules import only this file. */
export { environmentsRoute, environmentsPath } from "./screens/routes";
export type { Environment, EnvironmentVariable } from "./services/models";
export { EnvironmentDropdown } from "./components/EnvironmentDropdown";
export { activeEnvironmentSnapshot, scheduleEnvironmentRefresh } from "./services/cache";
export { useActiveBaseUrl } from "./hooks/useActiveBaseUrl";
export { useVariableValues } from "./hooks/useVariableValues";
export { useActiveEnvironment } from "./hooks/useActiveEnvironment";
export { useActiveEnvironmentId } from "./hooks/useActiveEnvironmentId";
export { clearEnvironmentSelection } from "./store/selection";
export { selectEnvironment } from "./store/selection";
export { activeEnvironmentId } from "./store/selection";
export { useEnvironments } from "./hooks/useEnvironments";
export { discardEnvironmentEdits, unsavedEnvironmentName } from "./store/edits";
export { environmentController } from "./services/controller";
export { getEnvironmentService } from "./services/instance";
export { environmentValues } from "./services/models";
export { applyVariables, resolveVariables, variableNamesIn, noVariables } from "./services/resolver";
export type { VariableValues, ResolvedText } from "./services/resolver";

import { environmentValues } from "../services/models";
import { noVariables, type VariableValues } from "../services/resolver";
import { useActiveEnvironment } from "./useActiveEnvironment";

/** Values for `{{variables}}`: the active environment's, else none. */
export function useVariableValues(): VariableValues {
  const environment = useActiveEnvironment();
  return environment ? environmentValues(environment) : noVariables;
}

import { applyVariables } from "../services/resolver";
import { useVariableValues } from "./useVariableValues";

/** `{{baseUrl}}` of the active environment, for the status bar. */
export function useActiveBaseUrl(): string | null {
  const values = useVariableValues();
  if (!values.has("baseUrl")) return null;
  const url = applyVariables(values, "{{baseUrl}}");
  return url === "" ? null : url;
}

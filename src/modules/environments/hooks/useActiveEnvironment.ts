import type { Environment } from "../services/models";
import { useEnvironments } from "./useEnvironments";
import { useActiveEnvironmentId } from "./useActiveEnvironmentId";

/** The chosen environment, or null when none is chosen or it is not in this project. */
export function useActiveEnvironment(): Environment | null {
  const id = useActiveEnvironmentId();
  const environments = useEnvironments().data ?? [];
  return environments.find((e) => e.id === id) ?? null;
}

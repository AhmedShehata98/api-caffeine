import { useCurrentProject } from "../../project/project";
import { useSelection } from "../store/selection";

/** The open project's selected environment. */
export function useActiveEnvironmentId(): string | null {
  const projectId = useCurrentProject().data?.id;
  return useSelection((s) => (projectId === undefined ? null : (s.byProject[projectId] ?? null)));
}

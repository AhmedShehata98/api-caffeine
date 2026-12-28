import { canEdit } from "../services/models";
import { useCurrentProjectRole } from "./useCurrentProjectRole";

/** True while the role loads or fails, so a slow network never greys out the editor. */
export function useCanEdit(): boolean {
  const role = useCurrentProjectRole();
  if (role.isPending || role.isError) return true;
  return canEdit(role.data);
}

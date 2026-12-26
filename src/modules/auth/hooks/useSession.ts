import type { AuthUser } from "../services/models";
import { useSessionStore } from "./useSessionStore";

/** The signed-in user, or null (signed out, loading or failed). */
export function useSession(): AuthUser | null {
  return useSessionStore((s) => s.session.user);
}

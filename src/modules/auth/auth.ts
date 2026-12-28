/** Public interface of the auth module. Other modules import only this file. */
export { AuthScreen } from "./screens/AuthScreen";
export { UserAvatar } from "./components/UserAvatar";
export { SessionGate } from "./screens/SessionGate";
export { getAuthRepository, getSessionStore } from "./services/instance";
export { useSession } from "./hooks/useSession";
export { useSessionStore } from "./hooks/useSessionStore";
export { userLabel } from "./services/models";
export type { AuthUser } from "./services/models";

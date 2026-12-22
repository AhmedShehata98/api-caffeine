/** Public interface of the auth module. Other modules import only this file. */
export { AuthScreen } from "./AuthScreen";
export { UserAvatar } from "./UserAvatar";
export { SessionGate } from "./SessionGate";
export { useSession, useSessionStore, getAuthRepository, getSessionStore } from "./session";
export { userLabel } from "./models";
export type { AuthUser } from "./models";

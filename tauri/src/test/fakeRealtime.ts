import type { PresenceUser, ProjectChange, ProjectLive } from "../lib/realtime/projectRealtime";

/** A stand-in for `ProjectRealtime` that tests can push changes and presence through. */
export function fakeRealtime() {
  const changes = new Set<(c: ProjectChange) => void>();
  const presence = new Set<(u: PresenceUser[]) => void>();
  const calls: string[] = [];
  const state = { users: [] as PresenceUser[] };
  const realtime: ProjectLive = {
    get users() {
      return state.users;
    },
    onChange: (l: (c: ProjectChange) => void) => (changes.add(l), () => changes.delete(l)),
    onPresence: (l: (u: PresenceUser[]) => void) => (presence.add(l), () => presence.delete(l)),
    start: (self) => void calls.push(`start ${self.userId}`),
    setOpenItem: async (item: string | null) => void calls.push(`item ${item}`),
    dispose: async () => void calls.push("dispose"),
  };
  return {
    realtime,
    calls,
    emitChange: (c: ProjectChange) => changes.forEach((l) => l(c)),
    emitPresence: (users: PresenceUser[]) => {
      state.users = users;
      presence.forEach((l) => l(users));
    },
  };
}

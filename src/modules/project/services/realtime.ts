import { create } from "zustand";

import { getSupabase } from "../../../lib/supabase/client";
import { ProjectRealtime, type PresenceUser, type ProjectChange, type ProjectLive } from "../../../lib/realtime/projectRealtime";

type ChangeListener = (change: ProjectChange) => void;

const listeners = new Set<ChangeListener>();
let active: ProjectLive | null = null;

/** Who else is in the open project. Empty while signed out or between projects. */
export const useProjectPresence = create<{ users: PresenceUser[] }>(() => ({ users: [] }));

/** Changes other people (and this user's other windows) make to the open project's data. */
export function subscribeProjectChanges(listener: ChangeListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Tells the others what this user is editing (null: nothing). */
export function setOpenItem(item: string | null): Promise<void> {
  return active?.setOpenItem(item) ?? Promise.resolve();
}

type RealtimeFactory = (projectId: string) => ProjectLive;
let factory: RealtimeFactory = (id) => new ProjectRealtime(getSupabase(), id);

/** Tests replace the channel so no socket is opened. */
export function setRealtimeFactoryForTests(next: RealtimeFactory | undefined): void {
  factory = next ?? ((id) => new ProjectRealtime(getSupabase(), id));
}

/** Opens the channel for a project; the returned function closes it. */
export function connectProjectRealtime(projectId: string, self: PresenceUser): () => void {
  const realtime = factory(projectId);
  active = realtime;
  const offChange = realtime.onChange((change) => {
    for (const listener of listeners) listener(change);
  });
  const offPresence = realtime.onPresence((users) => useProjectPresence.setState({ users }));
  realtime.start(self);
  return () => {
    offChange();
    offPresence();
    if (active === realtime) active = null;
    useProjectPresence.setState({ users: [] });
    void realtime.dispose();
  };
}

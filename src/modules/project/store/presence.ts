import { create } from "zustand";

import type { PresenceUser } from "../../../lib/realtime/projectRealtime";

/** Who else is in the open project. Empty while signed out or between projects. */
export const useProjectPresence = create<{ users: PresenceUser[] }>(() => ({ users: [] }));

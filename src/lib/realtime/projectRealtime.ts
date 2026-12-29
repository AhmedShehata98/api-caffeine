import {
  REALTIME_SUBSCRIBE_STATES,
  type RealtimeChannel,
  type RealtimePostgresChangesPayload,
  type SupabaseClient,
} from "@supabase/supabase-js";

import { streamingEnabled } from "../features";

/** Tables whose changes reach every client in the project (see the realtime migration). */
export const realtimeTables: readonly string[] = [
  "collections",
  "requests",
  "pipelines",
  "mcp_servers",
  "environments",
  "env_vars",
  ...(streamingEnabled ? ["stream_connections"] : []),
];

export type ChangeType = "insert" | "update" | "delete";

export interface ProjectChange {
  table: string;
  type: ChangeType;
  id: string;
  /** The new row; empty for deletes (the database sends only the key). */
  record: Record<string, unknown>;
}

export interface PresenceUser {
  userId: string;
  name: string;
  avatarUrl: string | null;
  /** What the user has open ("editing <item>"). */
  item: string | null;
}

interface Payload {
  eventType: string;
  new: Record<string, unknown>;
  old: Record<string, unknown>;
}

/** A change with an id, or null when the payload has none. */
export function toChange(table: string, payload: Payload): ProjectChange | null {
  const type: ChangeType = payload.eventType === "INSERT" ? "insert" : payload.eventType === "UPDATE" ? "update" : "delete";
  const source = type === "delete" ? payload.old : payload.new;
  const id = source.id;
  if (typeof id !== "string") return null;
  return { table, type, id, record: type === "delete" ? {} : payload.new };
}

const asString = (value: unknown) => (typeof value === "string" ? value : null);

/** One entry per user (the last tab wins), sorted by name. */
export function presenceUsers(state: Record<string, unknown[]>): PresenceUser[] {
  const byUser = new Map<string, PresenceUser>();
  for (const presences of Object.values(state)) {
    for (const data of presences) {
      if (typeof data !== "object" || data === null) continue;
      const record = Object.fromEntries(Object.entries(data));
      const userId = asString(record.user_id);
      if (userId === null) continue;
      byUser.set(userId, {
        userId,
        name: asString(record.name) ?? "",
        avatarUrl: asString(record.avatar_url),
        item: asString(record.item),
      });
    }
  }
  return [...byUser.values()].toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

const track = (user: PresenceUser) => ({
  user_id: user.userId,
  name: user.name,
  avatar_url: user.avatarUrl,
  item: user.item,
});

/** What the app needs from a live channel; tests supply their own. */
export interface ProjectLive {
  users: PresenceUser[];
  onChange: (listener: (change: ProjectChange) => void) => () => void;
  onPresence: (listener: (users: PresenceUser[]) => void) => () => void;
  start: (self: PresenceUser) => void;
  setOpenItem: (item: string | null) => Promise<void>;
  dispose: () => Promise<void>;
}

/** Live changes and who is online for one project. Port of `ProjectRealtime`. */
export class ProjectRealtime implements ProjectLive {
  private channel: RealtimeChannel | null = null;
  private disposed = false;
  private self: PresenceUser | null = null;
  private readonly changeListeners = new Set<(change: ProjectChange) => void>();
  private readonly presenceListeners = new Set<(users: PresenceUser[]) => void>();
  users: PresenceUser[] = [];

  constructor(
    private readonly client: SupabaseClient,
    readonly projectId: string,
  ) {}

  onChange(listener: (change: ProjectChange) => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  onPresence(listener: (users: PresenceUser[]) => void): () => void {
    this.presenceListeners.add(listener);
    return () => this.presenceListeners.delete(listener);
  }

  start(self: PresenceUser): void {
    this.self = self;
    const channel = this.client.channel(`project:${this.projectId}`, { config: { presence: { key: self.userId } } });
    this.channel = channel;
    const filter = `project_id=eq.${this.projectId}`;
    for (const table of realtimeTables) {
      const handle = (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) =>
        this.emitChange(table, { eventType: payload.eventType, new: payload.new, old: payload.old });
      channel
        .on("postgres_changes", { event: "INSERT", schema: "public", table, filter }, handle)
        .on("postgres_changes", { event: "UPDATE", schema: "public", table, filter }, handle)
        // Deletes cannot be filtered: the database sends only the primary key to everyone
        // listening to the table, so consumers drop ids they do not know.
        .on("postgres_changes", { event: "DELETE", schema: "public", table }, handle);
    }
    channel.on("presence", { event: "sync" }, () => this.syncPresence());
    channel.subscribe((status) => {
      if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) void channel.track(track(self));
    });
  }

  /** Tells the others which item this user has open (null: none). */
  async setOpenItem(item: string | null): Promise<void> {
    if (!this.channel || this.disposed || !this.self) return;
    this.self = { ...this.self, item };
    await this.channel.track(track(this.self));
  }

  private emitChange(table: string, payload: Payload): void {
    if (this.disposed) return;
    const change = toChange(table, payload);
    if (change) for (const listener of this.changeListeners) listener(change);
  }

  private syncPresence(): void {
    if (this.disposed || !this.channel) return;
    this.users = presenceUsers(this.channel.presenceState());
    for (const listener of this.presenceListeners) listener(this.users);
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    const channel = this.channel;
    this.channel = null;
    this.changeListeners.clear();
    this.presenceListeners.clear();
    if (channel) await this.client.removeChannel(channel);
  }
}

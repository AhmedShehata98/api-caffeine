import type { Result } from "../../../lib/ipc/result";
import type { ConnectionDraft, StreamConnection, StreamProtocol } from "./models";

export interface NewConnection {
  /** Made by the app, so a connection can be used before it is saved. */
  id: string;
  projectId: string;
  protocol: StreamProtocol;
  draft: ConnectionDraft;
}

export interface StreamConnectionRepository {
  list: (projectId: string) => Promise<Result<StreamConnection[]>>;
  create: (connection: NewConnection) => Promise<Result<StreamConnection>>;
  /** With `expectedVersion`, a row somebody else changed since is a `conflict` failure. */
  update: (current: StreamConnection, draft: ConnectionDraft, expectedVersion?: number) => Promise<Result<StreamConnection>>;
  rename: (current: StreamConnection, name: string) => Promise<Result<StreamConnection>>;
  delete: (projectId: string, id: string) => Promise<Result<void>>;
}

import { showFailure } from "../../../components/toast/toast";
import { readStreamSecrets } from "../../../lib/ipc/stream";
import { getSessionStore } from "../../auth/auth";
import { practicePreviews, practiceScheme, type PracticeExample } from "../constants/practice";
import { streamingPath } from "../constants/paths";
import { useStreamDrafts, type OpenConnection } from "../store/drafts";
import { nameFromAddress } from "./address";
import {
  emptyConnectionDraft,
  emptyMapping,
  mapSecrets,
  type ConnectionDraft,
  type StreamConnection,
  type StreamProtocol,
} from "./models";
import { ensureStreamScope } from "./scope";

/** Opens a saved connection for editing, with the secret values this device holds. */
export async function openSaved(connection: StreamConnection): Promise<void> {
  const { id, projectId, protocol, draft } = connection;
  let device: Record<string, string> = {};
  if (draft.secretKeys.length > 0) {
    await ensureStreamScope(getSessionStore().getState().session.user?.id ?? null, projectId);
    const read = await readStreamSecrets(projectId, id);
    if (read.ok) device = read.value;
    else showFailure(read.failure);
  }
  const missing: string[] = [];
  const filled = mapSecrets(draft, (key, value) => {
    if (value !== "" || !draft.secretKeys.includes(key)) return value;
    const kept = device[key] ?? "";
    if (kept === "") missing.push(key);
    return kept;
  });
  useStreamDrafts.getState().start({ id, projectId, protocol, saved: connection, baseline: filled, draft: filled, missing });
}

/** A new connection that is not saved. Returns its id. */
export function openNew(
  projectId: string,
  draft: ConnectionDraft = emptyConnectionDraft("New stream"),
  protocol: StreamProtocol = "sse",
): string {
  const open: OpenConnection = {
    id: crypto.randomUUID(),
    projectId,
    protocol,
    saved: null,
    baseline: draft,
    draft,
    missing: [],
  };
  useStreamDrafts.getState().start(open);
  return open.id;
}

/** A new connection to one of the practice streams. Returns its id. */
export function openPractice(projectId: string, { id, name }: PracticeExample): string {
  const empty = emptyConnectionDraft(`Practice: ${name}`);
  const request = { ...empty.request, url: `${practiceScheme}${id}` };
  return openNew(projectId, { ...empty, request, mapping: emptyMapping(practicePreviews[id]) });
}

/** A request as a new, unsaved connection; the request itself is not touched. Returns its path. */
export function openRequestAsStream(projectId: string, request: ConnectionDraft["request"]): string {
  const draft = { ...emptyConnectionDraft(nameFromAddress(request.url)), request: structuredClone(request) };
  const protocol = /^wss?:\/\//i.test(request.url.trim()) ? "websocket" : "sse";
  return `${streamingPath}/${protocol}/${openNew(projectId, draft, protocol)}`;
}

import { showFailure } from "../../../components/toast/toast";
import { readStreamSecrets } from "../../../lib/ipc/stream";
import { getSessionStore } from "../../auth/auth";
import { practiceScheme, type PracticeExample } from "../constants/practice";
import { streamingPath } from "../constants/paths";
import { useStreamDrafts, type OpenConnection } from "../store/drafts";
import { nameFromAddress } from "./address";
import { defaultChecks } from "./checks";
import { newLlmDraft } from "./llm/draft";
import { originKey, originOf } from "./llm/origin";
import {
  emptyConnectionDraft,
  emptyMapping,
  mapSecrets,
  type ConnectionDraft,
  type StreamConnection,
  type StreamProtocol,
} from "./models";
import { emptyPeer } from "./peer";
import { ensureStreamScope } from "./scope";

/** Opens a saved connection for editing, with the secret values this device holds. */
export async function openSaved(connection: StreamConnection): Promise<void> {
  const { id, projectId, protocol, draft } = connection;
  let device: Record<string, string> = {};
  if (draft.secretKeys.length > 0) {
    await ensureStreamScope(getSessionStore().getState().session.user?.id ?? null, projectId);
    const read = await readStreamSecrets(projectId, id);
    // A key kept for another address is not used at this one.
    const moved = read.ok && draft.llm !== null && read.value[originKey] !== originOf(draft.request.url);
    if (read.ok) device = moved ? {} : read.value;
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
  const aimed = protocol === "llm" && !draft.llm ? newLlmDraft(draft, "openai") : draft;
  const checked = aimed.checks.length > 0 ? aimed : { ...aimed, checks: defaultChecks(protocol) };
  // An address that was pasted is where the offer goes.
  const peer = protocol === "webrtc" ? (checked.peer ?? emptyPeer(checked.request.url ? "http" : "practice")) : null;
  const started = { ...checked, peer };
  const open: OpenConnection = {
    id: crypto.randomUUID(),
    projectId,
    protocol,
    saved: null,
    baseline: started,
    draft: started,
    missing: [],
  };
  useStreamDrafts.getState().start(open);
  return open.id;
}

/** A new connection to one of the practice examples. Returns its id. */
export function openPractice(projectId: string, protocol: StreamProtocol, example: PracticeExample): string {
  const empty = emptyConnectionDraft(`Practice: ${example.name}`);
  // The practice peer has no address.
  const url = protocol === "webrtc" ? "" : `${practiceScheme}${example.id}`;
  const request = { ...empty.request, url };
  const messages = (example.messages ?? []).map((m) => ({ ...m, id: crypto.randomUUID(), format: "json" as const }));
  const mapping = example.preview ? emptyMapping(example.preview) : empty.mapping;
  const checks = defaultChecks(protocol);
  // An answer is complete only with its end marker.
  if (example.preview === "answer") checks.push({ id: "default-done", rule: { type: "match", path: "", equals: "[DONE]", withinMs: 30_000 } });
  const connection = { ...empty, request, messages, mapping, checks };
  return openNew(projectId, protocol === "llm" ? newLlmDraft(connection, "practice") : connection, protocol);
}

/** A request as a new, unsaved connection; the request itself is not touched. Returns its path. */
export function openRequestAsStream(projectId: string, request: ConnectionDraft["request"]): string {
  const draft = { ...emptyConnectionDraft(nameFromAddress(request.url)), request: structuredClone(request) };
  const protocol = /^wss?:\/\//i.test(request.url.trim()) ? "websocket" : "sse";
  return `${streamingPath}/${protocol}/${openNew(projectId, draft, protocol)}`;
}

import { askConflict, askName } from "../../../components/dialog/dialogs";
import { showFailure, useToasts } from "../../../components/toast/toast";
import { keepChats } from "../../../lib/ipc/llm";
import { getSessionStore } from "../../auth/auth";
import { useStreamDrafts, type OpenConnection } from "../store/drafts";
import { upsertCachedConnection } from "./cache";
import { streamController } from "./controller";
import { getStreamConnectionRepository } from "./instance";
import { openSaved } from "./openConnection";
import { ensureStreamScope } from "./scope";

function done(open: OpenConnection, sent: OpenConnection["draft"], result: Awaited<ReturnType<typeof streamController.save>>): void {
  if (!result.ok) {
    showFailure(result.failure);
    return;
  }
  useStreamDrafts.getState().saved(open.id, result.value, sent);
  useToasts.getState().show("Saved");
}

/** Loads the teammate's version over the open draft. */
async function reload(open: OpenConnection): Promise<void> {
  const list = await getStreamConnectionRepository().list(open.projectId);
  if (!list.ok) {
    showFailure(list.failure);
    return;
  }
  const theirs = list.value.find((c) => c.id === open.id);
  if (!theirs) return;
  upsertCachedConnection(theirs);
  await openSaved(theirs);
}

export async function saveConnection(id: string): Promise<void> {
  const open = useStreamDrafts.getState().open[id];
  if (!open) return;
  await ensureStreamScope(getSessionStore().getState().session.user?.id ?? null, open.projectId);
  const { saved, draft, missing, projectId, protocol } = open;

  if (!saved) {
    const name = await askName({ title: "Save connection", confirmLabel: "Save", initialValue: draft.name });
    if (name === null) return;
    const created = await streamController.create({ id, projectId, protocol, draft: { ...draft, name } });
    done(open, draft, created);
    // Chats of an unsaved connection would end with the run.
    if (created.ok && protocol === "llm") {
      const kept = await keepChats({ projectId, connectionId: id });
      if (!kept.ok) showFailure(kept.failure);
    }
    return;
  }

  const input = { current: saved, draft, missingSecretKeys: missing };
  const result = await streamController.save({ ...input, expectedVersion: saved.version });
  if (result.ok || result.failure.kind !== "conflict") {
    done(open, draft, result);
    return;
  }
  const choice = await askConflict("This connection");
  if (choice === "reload") await reload(open);
  else if (choice === "overwrite") done(open, draft, await streamController.save(input));
}

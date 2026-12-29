import { askConfirm } from "../components/dialog/dialogs";
import { unsavedEnvironmentName } from "../modules/environments/environments";
import { confirmLeavingPipelines } from "../modules/pipelines/pipelines";
import { unsavedTabCount } from "../modules/requests/requests";
import { liveStreamCount, unsavedStreamCount } from "../modules/streaming/streaming";

const counted = (count: number, word: string) => (count > 0 ? [`${count} ${word}${count === 1 ? "" : "s"}`] : []);

/**
 * Asks once about unsaved requests, connections and environment edits, and about live
 * connections. Only asks: the caller drops them after a yes.
 */
async function confirmDiscard(intro: string): Promise<boolean> {
  const requests = unsavedTabCount();
  const connections = unsavedStreamCount();
  const environment = unsavedEnvironmentName();
  const parts = [
    ...counted(requests, "request"),
    ...counted(connections, "connection"),
    ...(environment === null ? [] : [`the environment "${environment}"`]),
  ];
  const live = liveStreamCount();
  const closing = live === 0 ? "" : `${live === 1 ? "1 live connection" : `${live} live connections`} will be closed.`;
  if (parts.length === 0) {
    return live === 0 || askConfirm({ title: "Close live connections?", message: closing, confirmLabel: "Close" });
  }
  const verb = requests + connections + (environment === null ? 0 : 1) === 1 ? "has" : "have";
  const last = parts.pop() ?? "";
  const listed = parts.length === 0 ? last : `${parts.join(", ")} and ${last}`;
  const text = `${listed} ${verb} unsaved changes that will be lost.`;
  return askConfirm({
    title: "Discard unsaved changes?",
    message: (requests > 0 ? intro : "") + text.charAt(0).toUpperCase() + text.slice(1) + (closing && ` ${closing}`),
    confirmLabel: "Discard",
    destructive: true,
  });
}

/** Before another project or organization opens. Pipeline drafts survive that, so they are not asked about. */
export const confirmLeavingProject = () => confirmDiscard("Open requests close when you leave this project. ");

/** Before the session or the app ends: everything unsaved lives in memory only. */
export const confirmLeavingSession = async () => (await confirmDiscard("")) && (await confirmLeavingPipelines());

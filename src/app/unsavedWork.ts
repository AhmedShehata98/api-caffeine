import { askConfirm } from "../components/dialog/dialogs";
import { unsavedEnvironmentName } from "../modules/environments/environments";
import { confirmLeavingPipelines } from "../modules/pipelines/pipelines";
import { unsavedTabCount } from "../modules/requests/requests";

/** Asks once about unsaved requests and environment edits. Only asks: the caller drops them after a yes. */
async function confirmDiscard(intro: string): Promise<boolean> {
  const requests = unsavedTabCount();
  const environment = unsavedEnvironmentName();
  const parts = [
    ...(requests > 0 ? [`${requests} ${requests === 1 ? "request" : "requests"}`] : []),
    ...(environment === null ? [] : [`the environment "${environment}"`]),
  ];
  if (parts.length === 0) return true;
  const verb = requests + (environment === null ? 0 : 1) === 1 ? "has" : "have";
  const text = `${parts.join(" and ")} ${verb} unsaved changes that will be lost.`;
  return askConfirm({
    title: "Discard unsaved changes?",
    message: (requests > 0 ? intro : "") + text.charAt(0).toUpperCase() + text.slice(1),
    confirmLabel: "Discard",
    destructive: true,
  });
}

/** Before another project or organization opens. Pipeline drafts survive that, so they are not asked about. */
export const confirmLeavingProject = () => confirmDiscard("Open requests close when you leave this project. ");

/** Before the session or the app ends: everything unsaved lives in memory only. */
export const confirmLeavingSession = async () => (await confirmDiscard("")) && (await confirmLeavingPipelines());

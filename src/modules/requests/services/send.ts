import { cancelRequest, releaseResponse, sendRequest } from "../../../lib/ipc/requests";
import { activeEnvironmentSnapshot } from "../../environments/environments";
import { activeTab, clearInFlight, isInFlight, markInFlight, useRequestTabs } from "../store/tabs";
import type { RequestTab } from "./models";

const tabs = () => useRequestTabs.getState();

/** The response a tab shows, so it can be released when replaced. */
const shownBody = (tab: RequestTab): string | null => (tab.sendState.kind === "success" ? tab.sendState.response.bodyId : null);

/**
 * Sends the open tab's request. Rust checks for missing secrets, fills `{{variables}}` and does
 * the work; this only tracks the state. Port of `SendNotifier.send`.
 */
export async function sendActiveRequest(projectId: string): Promise<void> {
  const tab = activeTab(tabs());
  if (!tab || tab.sendState.kind === "loading") return;
  const tabId = tab.id;
  const previous = shownBody(tab);

  markInFlight(tabId);
  tabs().setSendState(tabId, { kind: "loading" });
  const { values, missingSecrets } = activeEnvironmentSnapshot(projectId);
  const result = await sendRequest(tabId, tab.draft, values, missingSecrets);

  // Cancelled, or the tab was closed meanwhile: the outcome is not wanted.
  if (!isInFlight(tabId)) {
    if (result.ok) void releaseResponse(result.value.bodyId);
    return;
  }
  clearInFlight(tabId);
  if (previous !== null) void releaseResponse(previous);
  tabs().setSendState(
    tabId,
    result.ok
      ? { kind: "success", response: result.value, schemaSource: tab.draft.responseSchemaSource }
      : { kind: "failed", failure: result.failure },
  );
}

/** Stops the open tab's request. A response shown before it stays. */
export function cancelActiveRequest(): void {
  const tab = activeTab(tabs());
  if (!tab || !isInFlight(tab.id)) return;
  clearInFlight(tab.id);
  void cancelRequest(tab.id);
  tabs().setSendState(tab.id, { kind: "idle" });
}

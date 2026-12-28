import { Save, Send, Square } from "lucide-react";

import { Tooltip } from "../../../components/Tooltip";
import { filledButtonClass, outlinedButtonClass } from "../../../components/dialog/Dialog";
import { IconButton } from "../../../components/IconButton";
import { MethodPill } from "../../../components/MethodPill";
import { useActiveEnvironment, useVariableValues } from "../../environments/environments";
import { useCanEdit, useCurrentProject, viewerTooltip } from "../../project/project";
import { draftEdits } from "../services/draftEdits";
import { MethodMenu } from "./MethodMenu";
import { saveActiveRequest } from "../services/saveFlow";
import { cancelActiveRequest, sendActiveRequest } from "../services/send";
import { UrlField } from "./UrlField";
import { isGraphql, type HttpRequestDraft, type SendState } from "../services/models";
import { useMemo } from "react";

export function RequestBar({ draft, sendState }: { draft: HttpRequestDraft; sendState: SendState }) {
  const projectId = useCurrentProject().data?.id;
  const canEdit = useCanEdit();
  const values = useVariableValues();
  const environment = useActiveEnvironment();
  // A secret with no value on this device counts as known: the send explains what is missing.
  const names = useMemo(() => {
    const known = new Set(values.keys());
    for (const v of environment?.variables ?? []) if (v.enabled && v.key.trim() !== "") known.add(v.key.trim());
    return known;
  }, [values, environment]);
  const sending = sendState.kind === "loading";

  const send = () => {
    if (projectId) void sendActiveRequest(projectId);
  };

  return (
    <div className="flex items-center gap-2 p-3">
      {isGraphql(draft) ? (
        <MethodPill method="GQL" />
      ) : (
        <MethodMenu method={draft.method} onChange={draftEdits.setMethod} />
      )}
      <UrlField value={draft.url} variableNames={names} onChange={draftEdits.setUrl} onSubmit={send} />
      {sending ? (
        <button type="button" onClick={cancelActiveRequest} className={outlinedButtonClass}>
          <Square size={16} aria-hidden /> Cancel
        </button>
      ) : (
        <Tooltip text="Send (Ctrl+Enter)">
          <button type="button" onClick={send} className={filledButtonClass}>
            <Send size={16} aria-hidden /> Send
            <span className="hidden font-mono text-xs min-[720px]:inline">Ctrl+Enter</span>
          </button>
        </Tooltip>
      )}
      <IconButton
        icon={Save}
        label="Save"
        tooltip={canEdit ? "Save (Ctrl+S)" : viewerTooltip}
        disabled={!canEdit}
        onClick={() => projectId && void saveActiveRequest(projectId)}
      />
    </div>
  );
}

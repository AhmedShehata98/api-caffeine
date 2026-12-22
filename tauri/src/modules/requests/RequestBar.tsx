import { Save, Send, Square } from "lucide-react";

import { Tooltip } from "../../lib/ui/Tooltip";
import { filledButtonClass, outlinedButtonClass } from "../../lib/ui/Dialog";
import { useActiveEnvironment, useVariableValues } from "../environments/environments";
import { useCanEdit, useCurrentProject, viewerTooltip } from "../project/project";
import { draftEdits } from "./draftEdits";
import { MethodMenu } from "./MethodMenu";
import { saveActiveRequest } from "./saveFlow";
import { cancelActiveRequest, sendActiveRequest } from "./send";
import { UrlField } from "./UrlField";
import type { HttpRequestDraft, SendState } from "./models";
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
      <MethodMenu method={draft.method} onChange={draftEdits.setMethod} />
      <UrlField value={draft.url} variableNames={names} onChange={draftEdits.setUrl} onSubmit={send} />
      {sending ? (
        <button type="button" onClick={cancelActiveRequest} className={outlinedButtonClass}>
          <Square size={16} aria-hidden className="mr-2" /> Cancel
        </button>
      ) : (
        <Tooltip text="Send (Ctrl+Enter)">
          <button type="button" onClick={send} className={`${filledButtonClass} gap-2`}>
            <Send size={16} aria-hidden /> Send
            <span className="hidden font-mono text-xs min-[720px]:inline">Ctrl+Enter</span>
          </button>
        </Tooltip>
      )}
      <Tooltip text={canEdit ? "Save (Ctrl+S)" : viewerTooltip}>
        <button
          type="button"
          aria-label="Save"
          disabled={!canEdit}
          onClick={() => projectId && void saveActiveRequest(projectId)}
          className="rounded-full p-2 text-on-surface-variant hover:bg-surface-high disabled:opacity-40"
        >
          <Save size={20} aria-hidden />
        </button>
      </Tooltip>
    </div>
  );
}

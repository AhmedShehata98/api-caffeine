import { ArrowLeft, Pencil, Save } from "lucide-react";
import { useMemo } from "react";

import { askName } from "../../../../components/dialog/dialogs";
import { IconButton } from "../../../../components/IconButton";
import { useActiveEnvironment, useVariableValues } from "../../../environments/environments";
import { viewerTooltip } from "../../../project/project";
import { MethodMenu, paramsFromUrl, UrlField } from "../../../requests/requests";
import type { ConnectionDraft, StreamProtocol } from "../../services/models";

interface Props {
  protocol: StreamProtocol;
  draft: ConnectionDraft;
  unsaved: boolean;
  /** Why it cannot be saved, or `null`. */
  saveBlocked: string | null;
  onChange: (change: (draft: ConnectionDraft) => ConnectionDraft) => void;
  /** The connection switcher. */
  switcher: React.ReactNode;
  onSave: () => void;
  onBack: () => void;
  onSubmit: () => void;
  /** Connect or disconnect. */
  children?: React.ReactNode;
  /** The rhythm of the session, once it has messages. */
  wave?: React.ReactNode;
  /** State and counts, under the address. */
  status?: React.ReactNode;
}

export function ConnectionBar(props: Props) {
  const { protocol, draft, unsaved, saveBlocked, switcher, onChange, onSave, onBack, onSubmit, children, status, wave } = props;
  const values = useVariableValues();
  const environment = useActiveEnvironment();
  // A secret with no value on this device counts as known: connecting explains what is missing.
  const known = useMemo(() => {
    const names = new Set(values.keys());
    for (const v of environment?.variables ?? []) if (v.enabled && v.key.trim() !== "") names.add(v.key.trim());
    return names;
  }, [values, environment]);

  const rename = async () => {
    const name = await askName({ title: "Rename connection", confirmLabel: "Rename", initialValue: draft.name });
    if (name !== null && name.trim() !== "") onChange((d) => ({ ...d, name: name.trim() }));
  };

  return (
    <header className="flex flex-col gap-1 border-b border-outline-variant bg-surface-container px-3 py-2">
      <div className="flex items-center gap-2">
        <IconButton icon={ArrowLeft} label="All connections" size="dense" onClick={onBack} />
        {switcher}
        {unsaved ? <span role="img" aria-label="Unsaved changes" className="size-2 shrink-0 rounded-full bg-primary" /> : null}
        <IconButton icon={Pencil} label="Rename" size="dense" disabled={saveBlocked !== null} onClick={() => void rename()} />
        {saveBlocked ? <p className="min-w-0 truncate text-xs text-on-surface-variant">{saveBlocked}</p> : null}
      </div>
      <div className="flex items-center gap-2">
        {protocol === "websocket" ? null : (
          <MethodMenu
            method={draft.request.method}
            onChange={(method) => onChange((d) => ({ ...d, request: { ...d.request, method } }))}
          />
        )}
        <UrlField
          label="Stream address"
          placeholder={
            draft.socketio
              ? "https://example.com"
              : protocol === "websocket"
                ? "wss://example.com/socket"
                : "https://example.com/events"
          }
          value={draft.request.url}
          variableNames={known}
          onChange={(url) =>
            onChange((d) => ({ ...d, request: { ...d.request, url, params: paramsFromUrl(url, d.request.params) } }))
          }
          onSubmit={onSubmit}
        />
        {children}
        <IconButton
          icon={Save}
          label="Save"
          tooltip={saveBlocked === null ? "Save (Ctrl+S)" : viewerTooltip}
          disabled={saveBlocked !== null}
          onClick={onSave}
        />
      </div>
      {status}
      {wave}
    </header>
  );
}

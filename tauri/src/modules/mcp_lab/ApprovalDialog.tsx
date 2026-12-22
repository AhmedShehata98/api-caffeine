import { useState } from "react";

import type { McpApprovalSummary } from "../../lib/ipc/mcp";
import { Dialog, filledButtonClass, textButtonClass } from "../../lib/ui/Dialog";

interface Props {
  approval: McpApprovalSummary;
  onApprove: (remember: boolean) => void;
  onCancel: () => void;
}

/** Asked before a local program is started on this device. */
export function ApprovalDialog({ approval, onApprove, onCancel }: Props) {
  const [remember, setRemember] = useState(false);
  const fields = [
    ["Executable", approval.executable],
    ["Arguments", approval.arguments],
    ["Working directory", approval.directory],
    ["Environment keys", approval.environmentKeys.join(", ")],
  ] as const;
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onCancel()}
      title="Allow local server launch?"
      width={560}
      actions={
        <>
          <button type="button" className={textButtonClass} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className={filledButtonClass} onClick={() => onApprove(remember)}>
            Approve and connect
          </button>
        </>
      }
    >
      <div className="max-h-[60vh] space-y-3 overflow-y-auto text-sm">
        <p>
          This program will run on your device with the arguments and environment keys below. Only approve a server you
          trust.
        </p>
        <dl className="space-y-3">
          {fields.map(([label, value]) => (
            <div key={label}>
              <dt className="font-medium">{label}</dt>
              <dd className="font-mono break-all select-text">{value}</dd>
            </div>
          ))}
        </dl>
        {approval.changedFields.length > 0 ? (
          <p>Changed since last approval: {approval.changedFields.join(", ")}</p>
        ) : null}
        {approval.storageUnavailable ? <p>Device storage is unavailable. You can approve this launch once.</p> : null}
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={remember}
            disabled={approval.storageUnavailable}
            onChange={(event) => setRemember(event.target.checked)}
          />
          <span className="truncate">Remember on this device</span>
        </label>
      </div>
    </Dialog>
  );
}

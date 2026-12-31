import { Plug, Unplug } from "lucide-react";

import { smallTextButtonClass } from "../../../../components/buttons";
import { IconButton } from "../../../../components/IconButton";
import type { StreamStatus } from "../../../../lib/ipc/stream";
import { join, leave } from "../../services/connect";
import { isOpen } from "../../store/sessions";

interface Props {
  connectionId: string;
  index: number;
  name: string;
  status: StreamStatus;
  /** Joining again needs a session that someone still holds open. */
  running: boolean;
  /** Where there is no room for words. */
  compact?: boolean;
}

/** A participant's own way out and back in. */
export function ParticipantButton({ connectionId, index, name, status, running, compact = false }: Props) {
  const open = isOpen(status);
  if (!open && !running) return null;
  const label = open ? `Disconnect ${name}` : `Connect ${name} again`;
  const act = () => void (open ? leave : join)(connectionId, index);
  return compact ? (
    <IconButton icon={open ? Unplug : Plug} label={label} size="dense" onClick={act} />
  ) : (
    <button type="button" className={smallTextButtonClass} onClick={act}>
      {label}
    </button>
  );
}

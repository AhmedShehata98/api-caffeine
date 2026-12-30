import { ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";

import { Dialog, filledButtonClass, textButtonClass } from "../../../../components/dialog/Dialog";
import { useDialogValue } from "../../../../components/dialog/useDialogValue";
import { menuContentClass, menuItemClass } from "../../../../components/menu";
import { TextField } from "../../../../components/TextField";
import { showFailure } from "../../../../components/toast/toast";
import { closeMeaning } from "../../constants/closeCodes";
import { closeWith, drop, dropOne } from "../../services/connect";
import { largeTonalButtonClass } from "../styles";

const quickCodes = [1000, 1001];

function CloseDialog({ connectionId, onDone }: { connectionId: string; onDone: () => void }) {
  const [code, setCode] = useState("4000");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const result = await closeWith(connectionId, Number(code), reason);
    if (result.ok) onDone();
    else setError(result.failure.message);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onDone()}
      title="Close with a code"
      actions={
        <>
          <button type="button" className={textButtonClass} onClick={onDone}>
            Cancel
          </button>
          <button type="submit" form="close-code" className={filledButtonClass}>
            Close connection
          </button>
        </>
      }
    >
      <form
        id="close-code"
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <TextField
          label="Code"
          type="number"
          autoFocus
          value={code}
          error={error}
          helper={closeMeaning(Number(code))}
          onChange={(e) => {
            setCode(e.target.value);
            setError(null);
          }}
        />
        <TextField label="Reason" value={reason} placeholder="Example: Session ended" onChange={(e) => setReason(e.target.value)} />
      </form>
    </Dialog>
  );
}

const report = (result: Awaited<ReturnType<typeof closeWith>>) => {
  if (!result.ok) showFailure(result.failure);
};

/** The other ways to end a WebSocket, beside Disconnect. */
interface Props {
  connectionId: string;
  socketIo: boolean;
  /** Participants by name, with whether each can be dropped; none for a single user. */
  people: { name: string; live: boolean }[];
}

export function CloseMenu({ connectionId, socketIo, people }: Props) {
  const [asking, setAsking] = useState(false);
  const shown = useDialogValue(asking);
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label="Ways to close"
            title="Ways to close"
            className={`${largeTonalButtonClass} rounded-l-lg! px-3!`}
          >
            <ChevronDown size={20} aria-hidden />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={4} className={menuContentClass}>
            {/* Socket.IO leaves its namespace; there is no code to choose. */}
            {(socketIo ? [] : quickCodes).map((code) => (
              <DropdownMenu.Item key={code} className={menuItemClass} onSelect={() => void closeWith(connectionId, code, "").then(report)}>
                Close {code}, {closeMeaning(code)}
              </DropdownMenu.Item>
            ))}
            {socketIo ? null : (
              <DropdownMenu.Item className={menuItemClass} onSelect={() => setAsking(true)}>
                Close with a code…
              </DropdownMenu.Item>
            )}
            <DropdownMenu.Item className={menuItemClass} onSelect={() => void drop(connectionId)}>
              Drop without closing
            </DropdownMenu.Item>
            {people.map((person, i) =>
              person.live ? (
                <DropdownMenu.Item
                  // Told apart by place, as their sockets are.
                  // oxlint-disable-next-line react/no-array-index-key
                  key={i}
                  className={menuItemClass}
                  onSelect={() => void dropOne(connectionId, i)}
                >
                  <span className="max-w-60 truncate">Drop only {person.name}</span>
                </DropdownMenu.Item>
              ) : null,
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {shown ? <CloseDialog connectionId={connectionId} onDone={() => setAsking(false)} /> : null}
    </>
  );
}

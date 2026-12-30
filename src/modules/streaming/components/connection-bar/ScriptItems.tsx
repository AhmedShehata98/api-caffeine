import { ListPlus, ListRestart, ListX, RotateCcw } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { askConfirm } from "../../../../components/dialog/dialogs";
import { menuItemClass } from "../../../../components/menu";
import { useToasts } from "../../../../components/toast/toast";
import { runScript } from "../../services/replay";
import type { ScriptStep } from "../../services/script";

interface Props {
  connectionId: string;
  /** What was sent in the session shown. */
  sent: ScriptStep[];
  /** The script kept with the connection. */
  script: ScriptStep[];
  canKeep: boolean;
  onScript: (script: ScriptStep[]) => void;
}

/** The menu items that run a session again (FR-94). */
export function ScriptItems({ connectionId, sent, script, canKeep, onScript }: Props) {
  const keep = async () => {
    const agreed = await askConfirm({
      title: "Keep a script?",
      message: `The ${sent.length} sent messages are kept as typed. Saving the connection shares them with the project.`,
      confirmLabel: "Keep script",
    });
    if (!agreed) return;
    onScript(sent);
    useToasts.getState().show("Script added. Save the connection to keep it.");
  };

  return (
    <>
      <DropdownMenu.Separator className="my-1 h-px bg-outline-variant" />
      <DropdownMenu.Item className={menuItemClass} disabled={sent.length === 0} onSelect={() => void runScript(connectionId, sent)}>
        <RotateCcw size={18} aria-hidden /> Run session again
      </DropdownMenu.Item>
      <DropdownMenu.Item className={menuItemClass} disabled={sent.length === 0 || !canKeep} onSelect={() => void keep()}>
        <ListPlus size={18} aria-hidden /> Keep as script
      </DropdownMenu.Item>
      {script.length > 0 ? (
        <>
          <DropdownMenu.Item className={menuItemClass} onSelect={() => void runScript(connectionId, script)}>
            <ListRestart size={18} aria-hidden /> Run script ({script.length})
          </DropdownMenu.Item>
          <DropdownMenu.Item className={menuItemClass} disabled={!canKeep} onSelect={() => onScript([])}>
            <ListX size={18} aria-hidden /> Remove script
          </DropdownMenu.Item>
        </>
      ) : null}
    </>
  );
}

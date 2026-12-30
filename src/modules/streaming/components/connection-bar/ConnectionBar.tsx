import { ArrowLeft, EllipsisVertical, FileDown, Pencil, Save } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { askName } from "../../../../components/dialog/dialogs";
import { IconButton } from "../../../../components/IconButton";
import { menuContentClass, menuItemClass } from "../../../../components/menu";
import { viewerTooltip } from "../../../project/project";
import type { ConnectionDraft } from "../../services/models";

interface Props {
  draft: ConnectionDraft;
  unsaved: boolean;
  /** Why it cannot be saved, or `null`. */
  saveBlocked: string | null;
  onChange: (change: (draft: ConnectionDraft) => ConnectionDraft) => void;
  /** The connection switcher. */
  switcher: React.ReactNode;
  /** State and clock, under the name. */
  status: React.ReactNode;
  onSave: () => void;
  onBack: () => void;
  /** The address, or the wave with its numbers. */
  children: React.ReactNode;
  /** The button that shows the setup. */
  setup: React.ReactNode;
  /** Connect or disconnect. */
  actions: React.ReactNode;
  /** Exports the session; `null` while there is nothing to export. */
  onExport: (() => void) | null;
  /** Further items of the "More" menu. */
  more?: React.ReactNode;
}

export function ConnectionBar(props: Props) {
  const { draft, unsaved, saveBlocked, switcher, status, onChange, onSave, onBack, children, setup, actions, onExport, more } = props;

  const rename = async () => {
    const name = await askName({ title: "Rename connection", confirmLabel: "Rename", initialValue: draft.name });
    if (name !== null && name.trim() !== "") onChange((d) => ({ ...d, name: name.trim() }));
  };

  return (
    <header className="flex min-h-16 shrink-0 items-center gap-2 rounded-3xl bg-stream-pane py-2 pr-3 pl-2 @max-[860px]:flex-wrap">
      <IconButton icon={ArrowLeft} label="All connections" onClick={onBack} />
      <div className="flex w-[min(18.75rem,30%)] shrink-0 flex-col @max-[1080px]:w-55 @max-[860px]:w-auto @max-[860px]:flex-1">
        <div className="flex min-w-0 items-center gap-1">
          {switcher}
          {unsaved ? <span role="img" aria-label="Unsaved changes" className="size-2 shrink-0 rounded-full bg-primary" /> : null}
          {saveBlocked ? (
            <span className="shrink-0 rounded-tag bg-stream-top px-2 py-0.5 text-xs font-semibold" title={saveBlocked}>
              View only
            </span>
          ) : null}
        </div>
        {status}
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-2 @max-[860px]:order-5 @max-[860px]:basis-full">{children}</div>
      {setup}
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <IconButton icon={EllipsisVertical} label={`More for ${draft.name}`} tooltip="More" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={4} className={menuContentClass}>
            <DropdownMenu.Item className={menuItemClass} disabled={saveBlocked !== null} onSelect={() => void rename()}>
              <Pencil size={18} aria-hidden /> Rename
            </DropdownMenu.Item>
            <DropdownMenu.Item className={menuItemClass} disabled={onExport === null} onSelect={() => onExport?.()}>
              <FileDown size={18} aria-hidden /> Export session…
            </DropdownMenu.Item>
            {more}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <IconButton
        icon={Save}
        label="Save"
        tooltip={saveBlocked === null ? "Save (Ctrl+S)" : viewerTooltip}
        disabled={saveBlocked !== null}
        onClick={onSave}
      />
      {actions}
    </header>
  );
}

import { EllipsisVertical, type LucideIcon } from "lucide-react";
import { ContextMenu, DropdownMenu } from "radix-ui";
import type { ReactNode } from "react";

import { IconButton } from "./IconButton";
import { menuContentClass, menuDangerClass, menuItemClass } from "./menu";

export interface MenuAction {
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  destructive?: boolean;
  disabled?: boolean;
}

/** A list row whose actions open on right click and from a "More" button. */
export function MenuRow({
  actions,
  moreLabel = "More",
  className = "",
  children,
}: {
  actions: MenuAction[];
  moreLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  const items = (Item: typeof ContextMenu.Item | typeof DropdownMenu.Item) =>
    actions.map((action) => (
      <Item
        key={action.label}
        disabled={action.disabled}
        onSelect={action.onSelect}
        className={`${menuItemClass} ${action.destructive ? menuDangerClass : ""}`}
      >
        <action.icon size={18} aria-hidden /> {action.label}
      </Item>
    ));
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>
        <div className={`flex items-center ${className}`}>
          {children}
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <IconButton icon={EllipsisVertical} label={moreLabel} size="dense" tooltip={null} className="text-inherit" />
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="end" sideOffset={4} className={menuContentClass}>
                {items(DropdownMenu.Item)}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className={menuContentClass}>{items(ContextMenu.Item)}</ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

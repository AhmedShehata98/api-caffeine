import { Building2, IdCard, Check, Link as LinkIcon, Plus, Settings, Trash2 } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { menuContentClass, menuItemClass, menuSeparatorClass } from "../../../components/menu";
import { smallTextButtonClass } from "../../../components/buttons";
import { useOrganizationDialogs, showJoinDialog } from "../store/dialogs";
import { startCreateOrganization } from "../services/flows";
import { organizationController } from "../services/controller";
import { useCurrentOrganization } from "../hooks/useCurrentOrganization";
import { useOrganizations } from "../hooks/useOrganizations";

/** The organization name in the top bar, with the menu to switch, create, join and restore. */
export function OrganizationSwitcher({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { membership: current } = useCurrentOrganization();
  const all = useOrganizations().data ?? [];
  if (!current) return null;
  const Icon = current.organization.type === "personal" ? IdCard : Building2;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`Organization: ${current.organization.name}`}
          className={smallTextButtonClass}
        >
          <Icon size={18} aria-hidden />
          <span className="max-w-40 truncate">{current.organization.name}</span>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} className={menuContentClass}>
          {all.map((m) => (
            <DropdownMenu.Item
              key={m.organization.id}
              data-current={m.organization.id === current.organization.id}
              className={menuItemClass}
              onSelect={() => {
                if (m.organization.id !== current.organization.id) void organizationController.switchTo(m.organization.id);
              }}
            >
              <span className="w-[18px]">{m.organization.id === current.organization.id ? <Check size={18} aria-hidden /> : null}</span>
              <span className="min-w-0 flex-1 truncate">{m.organization.name}</span>
              {m.organization.type === "personal" ? <span className="text-xs">Personal</span> : null}
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator className={menuSeparatorClass} />
          <DropdownMenu.Item className={menuItemClass} onSelect={onOpenSettings}>
            <Settings size={18} aria-hidden /> Organization settings
          </DropdownMenu.Item>
          <DropdownMenu.Item className={menuItemClass} onSelect={() => void startCreateOrganization()}>
            <Plus size={18} aria-hidden /> New organization…
          </DropdownMenu.Item>
          <DropdownMenu.Item className={menuItemClass} onSelect={() => showJoinDialog()}>
            <LinkIcon size={18} aria-hidden /> Join with invitation link…
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className={menuItemClass}
            onSelect={() => useOrganizationDialogs.getState().show({ kind: "deleted" })}
          >
            <Trash2 size={18} aria-hidden /> Deleted organizations…
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

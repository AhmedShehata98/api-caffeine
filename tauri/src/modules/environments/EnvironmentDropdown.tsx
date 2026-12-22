import { ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { menuContentClass, menuItemClass } from "../../lib/ui/menu";
import { useActiveEnvironment, useActiveEnvironmentId, useEnvironments } from "./queries";

/** Picks the environment `{{variables}}` resolve against. */
export function EnvironmentDropdown() {
  const environments = useEnvironments().data ?? [];
  const active = useActiveEnvironment();
  const select = useActiveEnvironmentId((s) => s.select);
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`Environment: ${active?.name ?? "No environment"}`}
          className="flex h-8 items-center gap-2 rounded-full border border-outline px-3 text-sm hover:bg-surface-high"
        >
          <span
            aria-hidden
            className={`size-2 shrink-0 rounded-full ${active ? "bg-primary" : "bg-on-surface-variant"}`}
          />
          <span className="max-w-40 truncate">{active?.name ?? "No environment"}</span>
          <ChevronDown size={16} aria-hidden />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className={menuContentClass}>
          <DropdownMenu.Item className={menuItemClass} onSelect={() => select(null)}>
            No environment
          </DropdownMenu.Item>
          {environments.map((environment) => (
            <DropdownMenu.Item key={environment.id} className={menuItemClass} onSelect={() => select(environment.id)}>
              <span className="max-w-60 truncate">{environment.name}</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

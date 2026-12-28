import { Check, ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { menuContentClass, menuItemClass } from "../../../components/menu";
import { useCurrentProject } from "../../project/project";
import { useActiveEnvironment } from "../hooks/useActiveEnvironment";
import { selectEnvironment } from "../store/selection";
import { useEnvironments } from "../hooks/useEnvironments";

function Mark({ current }: { current: boolean }) {
  return <span className="w-[18px] shrink-0">{current ? <Check size={18} aria-hidden /> : null}</span>;
}

/** Picks the environment `{{variables}}` resolve against. */
export function EnvironmentDropdown() {
  const environments = useEnvironments().data ?? [];
  const active = useActiveEnvironment();
  const projectId = useCurrentProject().data?.id;
  const select = (id: string | null) => {
    if (projectId !== undefined) selectEnvironment(projectId, id);
  };
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`Environment: ${active?.name ?? "No environment"}`}
          className="state-layer flex h-8 shrink-0 items-center gap-2 rounded-full border border-input-border px-3 text-label-l"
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
          <DropdownMenu.Item data-current={active === null} className={menuItemClass} onSelect={() => select(null)}>
            <Mark current={active === null} />
            No environment
          </DropdownMenu.Item>
          {environments.map((environment) => (
            <DropdownMenu.Item
              key={environment.id}
              data-current={environment.id === active?.id}
              className={menuItemClass}
              onSelect={() => select(environment.id)}
            >
              <Mark current={environment.id === active?.id} />
              <span className="max-w-60 truncate">{environment.name}</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

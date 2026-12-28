import { Check, ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { menuContentClass, menuItemClass } from "../../../components/menu";
import { smallTextButtonClass } from "../../../components/buttons";
import { projectController } from "../services/controller";
import { useOrganizationProjects } from "../hooks/useOrganizationProjects";
import { useCurrentProject } from "../hooks/useCurrentProject";

/** The open project in the top bar. With two or more projects it opens a menu to switch. */
export function ProjectSwitcher() {
  const current = useCurrentProject().data;
  const projects = useOrganizationProjects(current?.organizationId).data ?? [];
  if (!current) return null;
  if (projects.length < 2) {
    return <span className="max-w-40 truncate px-2 text-sm">{current.name}</span>;
  }
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`Project: ${current.name}`}
          className={smallTextButtonClass}
        >
          <span className="max-w-36 truncate">{current.name}</span>
          <ChevronDown size={18} aria-hidden />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} className={menuContentClass}>
          {projects.map((project) => (
            <DropdownMenu.Item
              key={project.id}
              data-current={project.id === current.id}
              className={menuItemClass}
              onSelect={() => {
                if (project.id !== current.id) void projectController.open(project.id, current.id);
              }}
            >
              <span className="w-[18px]">{project.id === current.id ? <Check size={18} aria-hidden /> : null}</span>
              <span className="truncate">{project.name}</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

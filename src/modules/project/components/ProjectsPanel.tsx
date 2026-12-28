import { FolderKanban, Plus } from "lucide-react";
import { useState } from "react";

import { failureMessage } from "../../../lib/query";
import { askName } from "../../../components/dialog/dialogs";
import { filledButtonClass, textButtonClass } from "../../../components/dialog/Dialog";
import { showFailure } from "../../../components/toast/toast";
import { ErrorView, LoadingView } from "../../../components/StateView";
import { useDialogValue } from "../../../components/dialog/useDialogValue";
import { isAdminRole, type OrganizationMembership } from "../../organization/organization";
import { projectController } from "../services/controller";
import type { Project } from "../services/models";
import { ProjectSettingsDialog } from "./ProjectSettingsDialog";
import { useOrganizationProjects } from "../hooks/useOrganizationProjects";
import { useCurrentProject } from "../hooks/useCurrentProject";

export function ProjectsPanel({ membership, onOpened }: { membership: OrganizationMembership; onOpened?: () => void }) {
  const org = membership.organization;
  const isAdmin = isAdminRole(membership.role);
  const projects = useOrganizationProjects(org.id);
  const current = useCurrentProject().data;
  const [settings, setSettings] = useState<Project | null>(null);
  const shownSettings = useDialogValue(settings);

  async function create() {
    const name = await askName({ title: "New project", confirmLabel: "Create", label: "Project name" });
    if (name === null) return;
    const result = await projectController.create(org.id, name);
    if (!result.ok) showFailure(result.failure);
  }

  async function open(project: Project) {
    if (await projectController.open(project.id, current?.id)) onOpened?.();
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center px-6 py-4">
        <h2 className="flex-1 text-title-m">Projects</h2>
        <button type="button" disabled={!isAdmin} className={filledButtonClass} onClick={() => void create()}>
          <Plus size={18} aria-hidden /> New project
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {projects.isPending ? (
          <LoadingView label="Loading projects…" />
        ) : projects.isError ? (
          <ErrorView message={failureMessage(projects.error)} onRetry={() => void projects.refetch()} />
        ) : (
          <ul>
            {projects.data.map((project) => (
              <li key={project.id} className="state-layer flex items-center gap-3 px-6 py-2">
                <button
                  type="button"
                  className="flex min-h-10 min-w-0 flex-1 items-center gap-3 text-left"
                  onClick={() => void open(project)}
                >
                  <FolderKanban size={22} aria-hidden className="shrink-0 text-on-surface-variant" />
                  <span className="min-w-0">
                    <span className="block truncate">{project.name}</span>
                    {project.id === current?.id ? (
                      <span className="block text-xs text-on-surface-variant">Open now</span>
                    ) : null}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`${isAdmin ? "Access" : "Details"}, ${project.name}`}
                  className={textButtonClass}
                  onClick={() => setSettings(project)}
                >
                  {isAdmin ? "Access" : "Details"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {shownSettings ? (
        <ProjectSettingsDialog project={shownSettings} canManage={isAdmin} onClose={() => setSettings(null)} />
      ) : null}
    </div>
  );
}

import { EllipsisVertical, Plus } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";

import type { Result } from "../../lib/ipc/result";
import { failureMessage } from "../../lib/query";
import { askConfirm, askName } from "../../lib/ui/dialogs";
import { menuContentClass, menuItemClass } from "../../lib/ui/menu";
import { Switch } from "../../lib/ui/Switch";
import { Tooltip } from "../../lib/ui/Tooltip";
import { showFailure } from "../../lib/ui/toast";
import { useCanEdit, useCurrentProject, viewerTooltip } from "../project/project";
import { environmentController } from "./controller";
import type { Environment, EnvironmentVariable } from "./models";
import { useEnvironments } from "./queries";
import { VariableTable } from "./VariableTable";

const report = (result: Result<unknown>) => {
  if (!result.ok) showFailure(result.failure);
};

async function rename(environment: Environment) {
  const name = await askName({
    title: "Rename environment",
    confirmLabel: "Rename",
    label: "Environment name",
    initialValue: environment.name,
  });
  if (name === null) return;
  report(await environmentController.rename(environment, name));
}

/** Environments of the open project: a list and a variable editor. */
export function EnvironmentsScreen() {
  const project = useCurrentProject().data;
  const query = useEnvironments();
  const canEdit = useCanEdit();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [edits, setEdits] = useState<EnvironmentVariable[] | null>(null);

  if (query.isPending) return <p className="p-6 text-sm text-on-surface-variant">Loading environments…</p>;
  if (query.isError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2">
        <p className="text-sm">{failureMessage(query.error)}</p>
        <button type="button" className="text-sm text-primary" onClick={() => void query.refetch()}>
          Retry
        </button>
      </div>
    );
  }

  const environments = query.data;
  const selected = environments.find((e) => e.id === selectedId) ?? null;

  const select = (environment: Environment) => {
    setSelectedId(environment.id);
    setEdits(null);
  };

  const create = async () => {
    if (!project) return;
    const name = await askName({ title: "New environment", confirmLabel: "Create", label: "Environment name" });
    if (name === null) return;
    const result = await environmentController.create(project.id, name);
    if (result.ok) select(result.value);
    else showFailure(result.failure);
  };

  const remove = async (environment: Environment) => {
    const confirmed = await askConfirm({
      title: "Delete environment",
      message: `Delete "${environment.name}" and its variables?`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!confirmed) return;
    const result = await environmentController.delete(environment);
    if (!result.ok) {
      showFailure(result.failure);
    } else if (selectedId === environment.id) {
      setSelectedId(null);
      setEdits(null);
    }
  };

  const save = async (environment: Environment) => {
    if (edits === null) return;
    const result = await environmentController.saveVariables(environment, edits);
    if (result.ok) setEdits(null);
    else showFailure(result.failure);
  };

  return (
    <div className="flex h-full">
      <aside className="flex w-[280px] shrink-0 flex-col border-r border-outline-variant bg-surface-container">
        <div className="flex items-center gap-2 p-3">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-medium">Environments</h1>
            <p className="truncate text-xs text-on-surface-variant">
              {environments.length} {environments.length === 1 ? "environment" : "environments"}
            </p>
          </div>
          <Tooltip text={canEdit ? "New environment" : viewerTooltip}>
            <button
              type="button"
              aria-label="New environment"
              disabled={!canEdit}
              onClick={() => void create()}
              className="rounded-full p-2 hover:bg-surface-high disabled:opacity-50"
            >
              <Plus size={20} aria-hidden />
            </button>
          </Tooltip>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {environments.map((environment) => (
            <li key={environment.id}>
              <div
                className={`flex items-center rounded-card pr-1 pl-3 ${
                  environment.id === selected?.id ? "bg-primary-container/55" : "hover:bg-surface-high"
                }`}
              >
                <button
                  type="button"
                  onClick={() => select(environment)}
                  className="min-w-0 flex-1 truncate py-2 text-left text-sm"
                >
                  {environment.name}
                </button>
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger asChild>
                    <button
                      type="button"
                      aria-label={`More for ${environment.name}`}
                      className="rounded-full p-1.5 text-on-surface-variant hover:bg-surface-highest"
                    >
                      <EllipsisVertical size={18} aria-hidden />
                    </button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content align="end" sideOffset={4} className={menuContentClass}>
                      <DropdownMenu.Item
                        disabled={!canEdit}
                        className={menuItemClass}
                        onSelect={() => void rename(environment)}
                      >
                        Rename
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        disabled={!canEdit}
                        className={menuItemClass}
                        onSelect={() => void remove(environment)}
                      >
                        Delete
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              </div>
            </li>
          ))}
        </ul>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col">
        {selected === null ? (
          <p className="m-auto text-sm">Select or create an environment</p>
        ) : (
          <>
            <div className="flex items-center gap-3 p-3">
              <h2 className="min-w-0 flex-1 truncate font-headline text-base">{selected.name}</h2>
              <button
                type="button"
                disabled={edits === null || !canEdit}
                onClick={() => void save(selected)}
                className="h-9 rounded-full bg-primary px-5 text-sm text-on-primary disabled:opacity-40"
              >
                Save
              </button>
            </div>
            <div className="px-4">
              <Switch
                label="Production environment"
                description="Pipeline runs require confirmation."
                checked={selected.isProduction}
                disabled={!canEdit}
                onCheckedChange={(value) => void environmentController.setProduction(selected, value).then(report)}
              />
            </div>
            {/* Viewers can read the table but not edit it. */}
            <fieldset disabled={!canEdit} className="min-h-0 flex-1 overflow-y-auto">
              <VariableTable key={selected.id} variables={edits ?? selected.variables} onChange={setEdits} />
            </fieldset>
          </>
        )}
      </section>
    </div>
  );
}

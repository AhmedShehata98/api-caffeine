import { useBlocker } from "@tanstack/react-router";
import { EllipsisVertical, Layers, Pencil, Plus, Trash2 } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";

import type { Result } from "../../../lib/ipc/result";
import { failureMessage } from "../../../lib/query";
import { askConfirm, askName } from "../../../components/dialog/dialogs";
import { filledButtonClass } from "../../../components/buttons";
import { IconButton } from "../../../components/IconButton";
import { listRowClass, listRowSelectedClass } from "../../../components/list";
import { menuContentClass, menuDangerClass, menuItemClass } from "../../../components/menu";
import { Switch } from "../../../components/Switch";
import { EmptyView, ErrorView, LoadingView } from "../../../components/StateView";
import { showFailure } from "../../../components/toast/toast";
import { useCanEdit, useCurrentProject, viewerTooltip } from "../../project/project";
import { environmentController } from "../services/controller";
import { discardEnvironmentEdits, editVariables, useEnvironmentEdits } from "../store/edits";
import type { Environment } from "../services/models";
import { useEnvironments } from "../hooks/useEnvironments";
import { VariableTable } from "../components/VariableTable";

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
  const edits = useEnvironmentEdits((s) => s.edits);
  const [selectedId, setSelectedId] = useState<string | null>(edits?.environmentId ?? null);

  const environments = query.data ?? [];
  const selected = environments.find((e) => e.id === selectedId) ?? null;
  const unsaved = edits !== null;

  /** True when nothing would be lost, or the user agrees to lose it. */
  const mayDiscard = async () => {
    if (edits === null) return true;
    const discard = await askConfirm({
      title: "Discard changes?",
      message: `The changes to "${edits.name}" are not saved yet.`,
      confirmLabel: "Discard",
      destructive: true,
    });
    if (discard) discardEnvironmentEdits();
    return discard;
  };
  // Leaving the section would lose the edits too.
  useBlocker({ shouldBlockFn: async () => !(await mayDiscard()), disabled: !unsaved, enableBeforeUnload: false });

  if (query.isPending) return <LoadingView label="Loading environments…" />;
  if (query.isError) {
    return (
      <div className="flex h-full items-center justify-center">
        <ErrorView message={failureMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const select = async (environment: Environment) => {
    if (environment.id === selectedId || !(await mayDiscard())) return;
    setSelectedId(environment.id);
  };

  const create = async () => {
    if (!project) return;
    const name = await askName({ title: "New environment", confirmLabel: "Create", label: "Environment name" });
    if (name === null) return;
    const result = await environmentController.create(project.id, name);
    if (result.ok) await select(result.value);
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
    }
  };

  const save = async (environment: Environment) => {
    if (edits === null) return;
    const result = await environmentController.saveVariables(environment, edits.variables);
    if (result.ok) discardEnvironmentEdits();
    else showFailure(result.failure);
  };

  return (
    <div className="flex h-full">
      <aside className="flex w-[280px] shrink-0 flex-col border-r border-outline-variant bg-surface-container">
        <div className="flex items-center gap-2 p-3">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-title-s">Environments</h1>
            <p className="truncate text-xs text-on-surface-variant">
              {environments.length} {environments.length === 1 ? "environment" : "environments"}
            </p>
          </div>
          <IconButton
            icon={Plus}
            label="New environment"
            tooltip={canEdit ? "New environment" : viewerTooltip}
            disabled={!canEdit}
            onClick={() => void create()}
          />
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {environments.map((environment) => (
            <li key={environment.id}>
              <div className={`${listRowClass} ${environment.id === selected?.id ? listRowSelectedClass : ""}`}>
                <button
                  type="button"
                  aria-current={environment.id === selected?.id ? "true" : undefined}
                  onClick={() => void select(environment)}
                  className="min-w-0 flex-1 truncate self-stretch pl-3 text-left text-sm focus-visible:-outline-offset-2"
                >
                  {environment.name}
                </button>
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger asChild>
                    <IconButton
                      icon={EllipsisVertical}
                      label={`More for ${environment.name}`}
                      tooltip={null}
                      size="dense"
                      className="text-inherit"
                    />
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content align="end" sideOffset={4} className={menuContentClass}>
                      <DropdownMenu.Item
                        disabled={!canEdit}
                        className={menuItemClass}
                        onSelect={() => void rename(environment)}
                      >
                        <Pencil size={18} aria-hidden /> Rename
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        disabled={!canEdit}
                        className={`${menuItemClass} ${menuDangerClass}`}
                        onSelect={() => void remove(environment)}
                      >
                        <Trash2 size={18} aria-hidden /> Delete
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
          <div className="m-auto">
            <EmptyView icon={Layers} message="Select or create an environment" />
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 px-4 py-3">
              <h2 className="min-w-0 flex-1 truncate font-headline text-title-l">{selected.name}</h2>
              {unsaved ? <span className="text-xs text-on-surface-variant">Unsaved changes</span> : null}
              <button
                type="button"
                disabled={!unsaved || !canEdit}
                onClick={() => void save(selected)}
                className={filledButtonClass}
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
              <VariableTable
                key={selected.id}
                variables={edits?.variables ?? selected.variables}
                onChange={(variables) => editVariables(selected, variables)}
              />
            </fieldset>
          </>
        )}
      </section>
    </div>
  );
}

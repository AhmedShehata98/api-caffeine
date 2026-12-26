import { CloudUpload, Copy, EllipsisVertical, Pencil, Plus, Route, Trash2 } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useState } from "react";

import { useSavedRequests } from "../../requests/requests";
import { storageFailure } from "../../../lib/failure";
import { fail } from "../../../lib/ipc/result";
import { failureMessage } from "../../../lib/query";
import { askConfirm } from "../../../components/dialog/dialogs";
import { filledButtonClass } from "../../../components/dialog/Dialog";
import { IconButton } from "../../../components/IconButton";
import { listRowClass, listRowSelectedClass } from "../../../components/list";
import { menuContentClass, menuDangerClass, menuItemClass } from "../../../components/menu";
import { ErrorView, LoadingView } from "../../../components/StateView";
import { showFailure } from "../../../components/toast/toast";
import { useDialogValue } from "../../../components/dialog/useDialogValue";
import { useCanEdit, useCurrentProject, viewerTooltip } from "../../project/project";
import { CreatePipelineDialog, type NewPipeline } from "../components/CreatePipelineDialog";
import { useDrafts, visiblePipeline } from "../store/drafts";
import { getPipelineService } from "../services/instance";
import { forgetResults, isRunning, useRun } from "../store/runs";
import { usePipelineLaunch, type PipelineLaunch } from "../store/launch";
import { stepsOf, type Pipeline } from "../services/models";
import { PipelineEditor } from "../components/PipelineEditor";
import { putPipeline, refreshPipelines } from "../services/cache";
import { usePipelines } from "../hooks/usePipelines";
import { TargetDialog } from "../components/TargetDialog";
import { TextEditDialog } from "../components/TextEditDialog";

const projectChanged = () => fail(storageFailure("Project changed. Close this dialog and try again."));

interface RowProps {
  pipeline: Pipeline;
  selected: boolean;
  pending: boolean;
  busy: boolean;
  canEdit: boolean;
  onSelect: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

function PipelineRow(props: RowProps) {
  const { pipeline, selected, pending, busy, canEdit, onSelect, onRename, onDuplicate, onDelete } = props;
  return (
    <li>
      <div className={`${listRowClass} gap-2 pl-3 ${selected ? listRowSelectedClass : ""}`}>
        {pending ? (
          <span title="Unsaved pipeline changes" className="shrink-0">
            <CloudUpload size={18} aria-label="Unsaved pipeline changes" />
          </span>
        ) : (
          <Route size={18} aria-hidden className={`shrink-0 ${selected ? "" : "text-on-surface-variant"}`} />
        )}
        <button
          type="button"
          title={pipeline.name}
          aria-current={selected ? "true" : undefined}
          onClick={onSelect}
          className="min-w-0 flex-1 truncate self-stretch text-left text-sm focus-visible:-outline-offset-2"
        >
          {pipeline.name}
        </button>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <IconButton
              icon={EllipsisVertical}
              label={`Actions for ${pipeline.name}`}
              tooltip={null}
              size="dense"
              disabled={busy}
              className="text-inherit"
            />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="end" sideOffset={4} className={menuContentClass}>
              <DropdownMenu.Item disabled={!canEdit} className={menuItemClass} onSelect={onRename}>
                <Pencil size={18} aria-hidden /> Rename
              </DropdownMenu.Item>
              <DropdownMenu.Item disabled={!canEdit} className={menuItemClass} onSelect={onDuplicate}>
                <Copy size={18} aria-hidden /> Duplicate
              </DropdownMenu.Item>
              <DropdownMenu.Item
                disabled={!canEdit}
                className={`${menuItemClass} ${menuDangerClass}`}
                onSelect={onDelete}
              >
                <Trash2 size={18} aria-hidden /> Delete
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    </li>
  );
}

/** Pipelines of the open project. Port of the list half of `PipelinesScreen`. */
export function PipelinesScreen() {
  const projectId = useCurrentProject().data?.id;
  const query = usePipelines();
  const canEdit = useCanEdit();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** The project the create dialog was opened in, and what the sidebar chose for it. */
  const [creating, setCreating] = useState<{ projectId: string; collectionId?: string; requestId?: string } | null>(
    null,
  );
  const [targeting, setTargeting] = useState<Extract<PipelineLaunch, { kind: "request" }> | null>(null);
  const [focus, setFocus] = useState<{ pipelineId: string; stepId: string } | null>(null);
  const [renaming, setRenaming] = useState<Pipeline | null>(null);
  const shownCreating = useDialogValue(creating);
  const shownTargeting = useDialogValue(targeting);
  const shownRenaming = useDialogValue(renaming);
  const [busy, setBusy] = useState(false);
  const drafts = useDrafts((state) => state.drafts);
  const running = useRun((state) => state.run?.running === true);
  const requests = useSavedRequests().data;

  useEffect(() => {
    if (projectId === undefined) return undefined;
    const take = ({ launch }: { launch: PipelineLaunch | null }) => {
      if (!launch) return;
      usePipelineLaunch.setState({ launch: null });
      if (launch.projectId !== projectId) showFailure(storageFailure("Project changed. Try again."));
      else if (isRunning()) {
        const doing = launch.kind === "request" ? "editing" : "creating";
        showFailure(storageFailure(`Stop the current run before ${doing} a pipeline.`));
      } else if (launch.kind === "request") setTargeting(launch);
      else setCreating({ projectId, collectionId: launch.collectionId });
    };
    // One may be waiting from before this screen opened.
    queueMicrotask(() => take(usePipelineLaunch.getState()));
    return usePipelineLaunch.subscribe(take);
  }, [projectId]);

  if (query.isPending) return <LoadingView label="Loading pipelines…" />;
  if (query.isError) {
    return (
      <div className="flex h-full items-center justify-center">
        <ErrorView message={failureMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const pipelines = query.data;
  const selected = pipelines.find((p) => p.id === selectedId) ?? null;

  const create = async (input: NewPipeline) => {
    if (creating === null || projectId !== creating.projectId) return projectChanged();
    const creatingIn = creating.projectId;
    const service = getPipelineService();
    const result =
      input.collectionId === null
        ? await service.create(creatingIn, input.name)
        : await service.createFromCollection({
            projectId: creatingIn,
            name: input.name,
            collectionId: input.collectionId,
            requestIds: input.requestIds,
          });
    if (result.ok) refreshPipelines(creatingIn);
    return result;
  };

  /** A pipeline with unsaved edits is saved or discarded first. */
  const settled = (pipeline: Pipeline) => {
    if (!drafts[pipeline.id]) return true;
    showFailure(storageFailure("Save or discard pipeline changes first."));
    return false;
  };

  const rename = async (pipeline: Pipeline, name: string) => {
    if (projectId !== pipeline.projectId) return projectChanged();
    const result = await getPipelineService().rename(pipeline, name);
    if (result.ok) {
      forgetResults(pipeline.id);
      refreshPipelines(pipeline.projectId);
      setSelectedId(pipeline.id);
    }
    return result;
  };

  const duplicate = async (pipeline: Pipeline) => {
    setBusy(true);
    const result = await getPipelineService().duplicate(pipeline, pipelines);
    if (result.ok) refreshPipelines(pipeline.projectId);
    else showFailure(result.failure);
    setBusy(false);
  };

  const remove = async (pipeline: Pipeline) => {
    const confirmed = await askConfirm({
      title: "Delete pipeline",
      message: `Delete "${pipeline.name}"? Original requests remain intact.`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!confirmed) return;
    setBusy(true);
    const result = await getPipelineService().delete(pipeline);
    if (result.ok) {
      refreshPipelines(pipeline.projectId);
      forgetResults(pipeline.id);
      if (selectedId === pipeline.id) setSelectedId(null);
    } else {
      showFailure(result.failure);
      refreshPipelines(pipeline.projectId);
    }
    setBusy(false);
  };

  const openCreate = () =>
    running
      ? showFailure(storageFailure("Stop the current run before creating a pipeline."))
      : setCreating(projectId === undefined ? null : { projectId });

  const addLaunched = async (pipeline: Pipeline) => {
    if (targeting === null || projectId !== targeting.projectId) return projectChanged();
    const request = requests.find((r) => r.id === targeting.requestId);
    if (!request) return fail(storageFailure("Request is missing or inaccessible."));
    if (drafts[pipeline.id]) return fail(storageFailure("Save pipeline changes before adding a request."));
    const result = await getPipelineService().addStep(pipeline, request);
    if (result.ok) putPipeline(result.value);
    else refreshPipelines(pipeline.projectId);
    return result;
  };

  return (
    <div className="flex h-full">
      <aside className="flex w-[280px] shrink-0 flex-col border-r border-outline-variant bg-surface-container">
        <div className="flex items-center gap-2 p-3">
          <h1 className="min-w-0 flex-1 truncate text-title-s">Pipelines</h1>
          <IconButton
            icon={Plus}
            label="Create pipeline"
            tooltip={canEdit ? "Create pipeline" : viewerTooltip}
            disabled={busy || !canEdit}
            onClick={openCreate}
          />
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {pipelines.map((pipeline) => (
            <PipelineRow
              key={pipeline.id}
              pipeline={pipeline}
              selected={pipeline.id === selected?.id}
              pending={drafts[pipeline.id] !== undefined}
              busy={busy || running}
              canEdit={canEdit}
              onSelect={() => setSelectedId(pipeline.id)}
              onRename={() => settled(pipeline) && setRenaming(pipeline)}
              onDuplicate={() => settled(pipeline) && void duplicate(pipeline)}
              onDelete={() => settled(pipeline) && void remove(pipeline)}
            />
          ))}
        </ul>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col">
        {selected ? (
          <PipelineEditor
            key={selected.id}
            pipeline={visiblePipeline(selected, drafts[selected.id])}
            initialFocusId={focus?.pipelineId === selected.id ? focus.stepId : null}
          />
        ) : (
          <div className="m-auto flex flex-col items-center gap-3 text-center">
            <Route size={40} aria-hidden className="text-on-surface-variant" />
            <h2 className="font-headline text-title-l">Connect your requests</h2>
            <p className="text-sm text-on-surface-variant">
              {pipelines.length > 0
                ? "Select a pipeline from the list or create a new one."
                : "Create a pipeline to organize a sequence of requests."}
            </p>
            {/* The header button is "Create pipeline" too, as in the Dart app. */}
            <button
              type="button"
              title={canEdit ? undefined : viewerTooltip}
              disabled={!canEdit}
              className={filledButtonClass}
              onClick={openCreate}
            >
              Create pipeline
            </button>
          </div>
        )}
      </section>
      {shownCreating === null ? null : (
        <CreatePipelineDialog
          initialCollectionId={shownCreating.collectionId}
          initialRequestId={shownCreating.requestId}
          create={create}
          onClose={(created) => {
            setCreating(null);
            if (created && created.projectId === projectId) setSelectedId(created.id);
          }}
        />
      )}
      {shownTargeting === null ? null : (
        <TargetDialog
          add={addLaunched}
          onNew={() => {
            setTargeting(null);
            setCreating(shownTargeting);
          }}
          onClose={(added) => {
            setTargeting(null);
            if (!added) return;
            const stepId = stepsOf(added)?.at(-1)?.id;
            setFocus(stepId === undefined ? null : { pipelineId: added.id, stepId });
            setSelectedId(added.id);
          }}
        />
      )}
      {shownRenaming === null ? null : (
        <TextEditDialog
          title="Rename pipeline"
          label="Pipeline name"
          confirmLabel="Rename"
          initialValue={shownRenaming.name}
          save={(name) => rename(shownRenaming, name)}
          onClose={() => setRenaming(null)}
        />
      )}
    </div>
  );
}

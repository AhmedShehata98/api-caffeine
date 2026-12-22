import { useOpenEditor } from "./drafts";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useState } from "react";

import { useCollections } from "../collections/collections";
import { useSavedRequests } from "../requests/requests";
import type { Result } from "../../lib/ipc/result";
import { validateName } from "../../lib/names";
import { queryClient } from "../../lib/query";
import { Dialog, filledButtonClass, textButtonClass } from "../../lib/ui/Dialog";
import type { Pipeline } from "./models";

export interface NewPipeline {
  name: string;
  /** Null for a blank pipeline. */
  collectionId: string | null;
  requestIds: string[];
}

interface Props {
  /** Set when the sidebar opened the dialog for a collection or one of its requests. */
  initialCollectionId?: string | undefined;
  initialRequestId?: string | undefined;
  create: (input: NewPipeline) => Promise<Result<Pipeline>>;
  onClose: (created: Pipeline | null) => void;
}

const fieldClass =
  "mt-1 h-10 w-full rounded-card border border-outline bg-surface px-3 text-on-surface outline-none focus:border-primary";
const moveClass = "rounded-full p-1.5 hover:bg-surface-highest disabled:opacity-40";

/** A new pipeline, blank or with one step per chosen request. Port of `PipelineCreateDialog`. */
export function CreatePipelineDialog({ initialCollectionId, initialRequestId, create, onClose }: Props) {
  useOpenEditor();
  const collections = useCollections();
  const requests = useSavedRequests();
  const [name, setName] = useState("Untitled pipeline");
  const [fromCollection, setFromCollection] = useState(initialCollectionId !== undefined);
  const [chosenCollection, setChosenCollection] = useState(initialCollectionId ?? "");
  /** Null until the user changes it: the sidebar's request, else the whole collection. */
  const [picked, setSelected] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allCollections = collections.data ?? [];
  const allRequests = requests.data;
  const collectionId = allCollections.some((c) => c.id === chosenCollection) ? chosenCollection : "";
  const options = allRequests.filter((r) => r.collectionId === collectionId);
  const byId = new Map(options.map((r) => [r.id, r]));
  const selected =
    picked ?? options.filter((r) => initialRequestId === undefined || r.id === initialRequestId).map((r) => r.id);

  const choose = (id: string) => {
    setChosenCollection(id);
    setSelected(allRequests.filter((r) => r.collectionId === id).map((r) => r.id));
    setError(null);
  };

  const move = (index: number, direction: -1 | 1) => {
    const next = [...selected];
    const [id] = next.splice(index, 1);
    if (id === undefined) return;
    next.splice(index + direction, 0, id);
    setSelected(next);
  };

  const submit = async () => {
    if (saving) return;
    const valid = validateName(name, "Pipeline name");
    if (valid.failure) {
      setError(valid.failure.message);
      return;
    }
    if (fromCollection && (collectionId === "" || selected.length === 0)) {
      setError("Select a collection and at least one request.");
      return;
    }
    setSaving(true);
    setError(null);
    const result = await create({
      name: valid.name,
      collectionId: fromCollection ? collectionId : null,
      requestIds: selected,
    });
    if (result.ok) {
      onClose(result.value);
      return;
    }
    setSaving(false);
    setError(result.failure.message);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !saving && onClose(null)}
      title="New pipeline"
      width={548}
      actions={
        <>
          {error === null ? null : (
            <p role="alert" className="mr-auto self-center text-sm text-error">
              {error}
            </p>
          )}
          <button type="button" className={textButtonClass} disabled={saving} onClick={() => onClose(null)}>
            Cancel
          </button>
          <button type="submit" form="new-pipeline" className={filledButtonClass} disabled={saving}>
            {saving ? "Creating" : "Create"}
          </button>
        </>
      }
    >
      <form
        id="new-pipeline"
        className="max-h-[60vh] space-y-3 overflow-y-auto"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="block text-sm">
          <span className="text-on-surface-variant">Pipeline name</span>
          <input
            autoFocus
            onFocus={(event) => event.target.select()}
            value={name}
            disabled={saving}
            onChange={(event) => setName(event.target.value)}
            className={fieldClass}
          />
        </label>
        <label className="block text-sm">
          <span className="text-on-surface-variant">Start from</span>
          <select
            value={fromCollection ? "collection" : "blank"}
            disabled={saving}
            onChange={(event) => {
              setFromCollection(event.target.value === "collection");
              setError(null);
            }}
            className={fieldClass}
          >
            <option value="blank">Blank pipeline</option>
            <option value="collection">Collection</option>
          </select>
        </label>
        {fromCollection ? (
          <>
            {collections.isError || requests.error ? (
              <p className="text-sm">
                Could not load collections or requests.{" "}
                <button type="button" className="text-primary" onClick={() => void queryClient.refetchQueries()}>
                  Retry
                </button>
              </p>
            ) : null}
            <label className="block text-sm">
              <span className="text-on-surface-variant">Collection</span>
              <select
                value={collectionId}
                disabled={saving || requests.isLoading}
                onChange={(event) => choose(event.target.value)}
                className={fieldClass}
              >
                <option value="" disabled>
                  Choose a collection
                </option>
                {allCollections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            {collectionId === "" ? null : (
              <>
                <p className="text-sm font-medium">Requests</p>
                {options.length === 0 ? (
                  <p className="text-sm">This collection has no saved requests.</p>
                ) : (
                  <ul className="max-h-36 overflow-y-auto">
                    {options.map((request) => (
                      <li key={request.id}>
                        <label className="flex items-center gap-2 py-1 text-sm">
                          <input
                            type="checkbox"
                            checked={selected.includes(request.id)}
                            disabled={saving}
                            onChange={(event) =>
                              setSelected(
                                event.target.checked
                                  ? [...selected, request.id]
                                  : selected.filter((id) => id !== request.id),
                              )
                            }
                          />
                          <span className="min-w-0 flex-1 truncate">{request.name}</span>
                          <span className="font-mono text-xs text-on-surface-variant">{request.draft.method}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-sm font-medium">Execution order</p>
                {selected.length === 0 ? (
                  <p className="text-sm">No requests selected.</p>
                ) : (
                  <ol aria-label="Execution order" className="max-h-36 overflow-y-auto">
                    {selected.map((id, index) => (
                      <li key={id} className="flex items-center gap-2 text-sm">
                        <span className="w-5 text-on-surface-variant">{index + 1}</span>
                        <span className="min-w-0 flex-1 truncate">{byId.get(id)?.name ?? "Request unavailable"}</span>
                        <button
                          type="button"
                          aria-label="Move request up"
                          disabled={saving || index === 0}
                          onClick={() => move(index, -1)}
                          className={moveClass}
                        >
                          <ArrowUp size={16} aria-hidden />
                        </button>
                        <button
                          type="button"
                          aria-label="Move request down"
                          disabled={saving || index === selected.length - 1}
                          onClick={() => move(index, 1)}
                          className={moveClass}
                        >
                          <ArrowDown size={16} aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </>
            )}
          </>
        ) : null}
      </form>
    </Dialog>
  );
}

import { useOpenEditor } from "../hooks/useOpenEditor";
import { useState } from "react";

import { useCollections } from "../../collections/collections";
import { isGraphql, useSavedRequests, type SavedRequest } from "../../requests/requests";
import type { Result } from "../../../lib/ipc/result";
import { queryClient } from "../../../lib/query";
import { Dialog, textButtonClass } from "../../../components/dialog/Dialog";
import { MethodPill } from "../../../components/MethodPill";
import { fieldClass } from "../../../components/forms";
import { listRowSelectedClass } from "../../../components/list";
import { EmptyView, ErrorView, LoadingView } from "../../../components/StateView";
import { useDestinations } from "../hooks/useDestinations";

interface Props {
  /** Null leaves the picker open, for a choice the user took back. */
  pick: (request: SavedRequest) => Promise<Result<unknown> | null>;
  onClose: () => void;
}

/** Saved requests grouped by collection, with search and Up / Down / Enter. */
export function RequestPickerDialog({ pick, onClose }: Props) {
  useOpenEditor();
  const requests = useSavedRequests();
  const collections = useCollections().data ?? [];
  const destinations = useDestinations(requests.data);
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; request: SavedRequest } | null>(null);

  const needle = query.toLowerCase().trim();
  // Pipelines cannot run GraphQL requests yet.
  const pickable = requests.data.filter((r) => !isGraphql(r.draft));
  const known = new Set(collections.map((c) => c.id));
  const groups = [
    ...collections.map((c) => ({ id: c.id, name: c.name, items: pickable.filter((r) => r.collectionId === c.id) })),
    { id: "", name: "Unknown collection", items: pickable.filter((r) => !known.has(r.collectionId)) },
  ]
    .map((group) => ({
      ...group,
      items: group.items.filter((r) =>
        `${group.name} ${r.name} ${r.draft.method} ${r.draft.url}`.toLowerCase().includes(needle),
      ),
    }))
    .filter((group) => group.items.length > 0);
  const matches = groups.flatMap((group) => group.items);
  const current = Math.max(
    0,
    matches.findIndex((r) => r.id === highlighted),
  );
  const activeId = matches[current]?.id;

  const select = async (request: SavedRequest) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    setHighlighted(request.id);
    const result = await pick(request);
    if (result?.ok) {
      onClose();
      return;
    }
    setSaving(false);
    if (result) setError({ message: result.failure.message, request });
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    if (event.key === "Enter") {
      event.preventDefault();
      const request = matches[current];
      if (request) void select(request);
      return;
    }
    const direction = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (direction === 0) return;
    event.preventDefault();
    const next = matches[Math.min(matches.length - 1, Math.max(0, current + direction))];
    if (!next) return;
    setHighlighted(next.id);
    document.getElementById(`pick-${next.id}`)?.scrollIntoView?.({ block: "nearest" });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !saving && onClose()}
      title="Add a request"
      width={568}
      actions={
        <>
          {error === null ? null : (
            <>
              <p role="alert" className="mr-auto self-center text-sm text-error">
                {error.message}
              </p>
              <button type="button" className={textButtonClass} onClick={() => void select(error.request)}>
                Retry selection
              </button>
            </>
          )}
          <button type="button" className={textButtonClass} disabled={saving} onClick={onClose}>
            Cancel
          </button>
          {saving ? <span className="self-center text-sm">Saving</span> : null}
        </>
      }
    >
      <label className="block text-sm">
        <span className="text-on-surface-variant">Search requests</span>
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="pick-list"
          aria-activedescendant={activeId === undefined ? undefined : `pick-${activeId}`}
          value={query}
          disabled={saving}
          onKeyDown={onKeyDown}
          onChange={(event) => {
            setQuery(event.target.value);
            setHighlighted(null);
            setError(null);
          }}
          className={`${fieldClass} mt-1`}
        />
      </label>
      <p className="mt-1 text-xs text-on-surface-variant">Use Up or Down to choose, Enter to add</p>
      <div id="pick-list" role="listbox" aria-label="Saved requests" className="mt-3 h-[45vh] overflow-y-auto">
        {requests.isLoading ? (
          <LoadingView label="Loading requests…" />
        ) : requests.error ? (
          <ErrorView message="Could not load requests." onRetry={() => void queryClient.refetchQueries()} />
        ) : matches.length === 0 ? (
          <EmptyView message="No matching saved requests." />
        ) : (
          groups.map((group) => (
            <div key={group.id} role="group" aria-label={group.name}>
              <p className="truncate py-2 text-title-s">{group.name}</p>
              {group.items.map((request) => (
                <div
                  key={request.id}
                  id={`pick-${request.id}`}
                  role="option"
                  aria-selected={request.id === activeId}
                  tabIndex={-1}
                  onClick={() => void select(request)}
                  onKeyDown={onKeyDown}
                  className={`state-layer flex cursor-pointer items-center gap-3 rounded-card px-3 py-2 ${
                    request.id === activeId ? listRowSelectedClass : ""
                  }`}
                >
                  <MethodPill method={request.draft.method} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{request.name}</span>
                    <span className={`block truncate font-mono text-xs ${request.id === activeId ? "" : "text-on-surface-variant"}`}>
                      {destinations.get(request.id)}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          ))
        )}
      </div>
    </Dialog>
  );
}

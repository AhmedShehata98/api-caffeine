import { useNavigate, useParams } from "@tanstack/react-router";
import { Copy, Pencil, Plus, Trash2 } from "lucide-react";

import { Tooltip } from "../../lib/ui/Tooltip";
import { useCollections } from "../../modules/collections/collections";
import { useSavedRequests } from "../../modules/requests/requests";
import { useCollectionActions } from "../sidebar/useCollectionActions";

const iconButton = "rounded-full p-2 hover:bg-surface-high";

/** One collection: its name, actions and requests. */
export function CollectionOverviewScreen() {
  const { collectionId } = useParams({ strict: false });
  const navigate = useNavigate();
  const actions = useCollectionActions();
  const collections = useCollections();
  const requests = useSavedRequests().data.filter((r) => r.collectionId === collectionId);
  const collection = collections.data?.find((c) => c.id === collectionId);

  if (!collection) {
    return (
      <div className="flex h-full items-center justify-center text-sm">
        {collections.isPending ? "Loading…" : "Collection not found."}
      </div>
    );
  }
  const count = `${requests.length} ${requests.length === 1 ? "request" : "requests"}`;
  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="flex items-center gap-1">
        <h1 title={collection.name} className="min-w-0 flex-1 truncate font-headline text-2xl">
          {collection.name}
        </h1>
        <Tooltip text="Rename">
          <button type="button" aria-label="Rename" className={iconButton} onClick={() => void actions.rename(collection)}>
            <Pencil size={20} aria-hidden />
          </button>
        </Tooltip>
        <Tooltip text="Duplicate">
          <button
            type="button"
            aria-label="Duplicate"
            className={iconButton}
            onClick={() => void actions.duplicate(collection)}
          >
            <Copy size={20} aria-hidden />
          </button>
        </Tooltip>
        <Tooltip text="Delete">
          <button
            type="button"
            aria-label="Delete"
            className={`${iconButton} text-error`}
            onClick={() =>
              void actions.remove(collection, requests.length).then((deleted) => {
                if (deleted) void navigate({ to: "/collections" });
              })
            }
          >
            <Trash2 size={20} aria-hidden />
          </button>
        </Tooltip>
      </div>
      <p className="text-sm text-on-surface-variant">{count}</p>
      <button
        type="button"
        disabled
        title="Requests arrive in slice 5"
        className="mt-4 flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm text-on-primary opacity-50"
      >
        <Plus size={18} aria-hidden /> New request
      </button>
      {requests.length === 0 ? (
        <p className="mt-4 text-sm">This collection has no requests yet.</p>
      ) : (
        <ul className="mt-4">
          {requests.map((request) => (
            <li key={request.id} className="flex items-center gap-3 rounded-card px-3 py-2">
              <span className="w-14 shrink-0 text-xs font-medium">{request.draft.method}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{request.name}</span>
                <span className="block truncate font-mono text-xs text-on-surface-variant">{request.draft.url}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import { useNavigate, useParams } from "@tanstack/react-router";
import { Braces, Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { filledButtonClass, outlinedButtonClass } from "../../components/buttons";
import { IconButton } from "../../components/IconButton";
import { MethodPill } from "../../components/MethodPill";
import { EmptyView, LoadingView } from "../../components/StateView";
import { useCollections } from "../../modules/collections/collections";
import { pillLabel, useSavedRequests } from "../../modules/requests/requests";
import { useCollectionActions } from "../sidebar/hooks/useCollectionActions";
import { useRequestActions } from "../sidebar/hooks/useRequestActions";

/** One collection: its name, actions and requests. */
export function CollectionOverviewScreen() {
  const { collectionId: current } = useParams({ strict: false });
  // The router drops the param at once, while this page stays on show until its exit animation starts.
  const [collectionId, setCollectionId] = useState(current);
  if (current !== undefined && current !== collectionId) setCollectionId(current);
  const navigate = useNavigate();
  const actions = useCollectionActions();
  const requestActions = useRequestActions();
  const collections = useCollections();
  const requests = useSavedRequests().data.filter((r) => r.collectionId === collectionId);
  const collection = collections.data?.find((c) => c.id === collectionId);

  if (!collection) {
    return (
      <div className="flex h-full items-center justify-center">
        {collections.isPending ? <LoadingView label="Loading…" /> : <EmptyView message="Collection not found." />}
      </div>
    );
  }
  const count = `${requests.length} ${requests.length === 1 ? "request" : "requests"}`;
  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="flex items-center gap-1">
        <h1 title={collection.name} className="min-w-0 flex-1 truncate font-headline text-headline-s">
          {collection.name}
        </h1>
        <IconButton icon={Pencil} label="Rename" onClick={() => void actions.rename(collection)} />
        <IconButton icon={Copy} label="Duplicate" onClick={() => void actions.duplicate(collection)} />
        <IconButton
          icon={Trash2}
          label="Delete"
          className="text-error"
          onClick={() =>
            void actions.remove(collection, requests.length).then((deleted) => {
              if (deleted) void navigate({ to: "/collections" });
            })
          }
        />
      </div>
      <p className="text-sm text-on-surface-variant">{count}</p>
      <button type="button" className={`${filledButtonClass} mt-4`} onClick={() => requestActions.openNew(collection.id)}>
        <Plus size={18} aria-hidden /> New HTTP request
      </button>
      <button
        type="button"
        className={`${outlinedButtonClass} mt-4 ml-2`}
        onClick={() => requestActions.openNew(collection.id, "graphql")}
      >
        <Braces size={18} aria-hidden /> New GraphQL request
      </button>
      {requests.length === 0 ? (
        <p className="mt-4 text-sm text-on-surface-variant">This collection has no requests yet.</p>
      ) : (
        <ul className="mt-4">
          {requests.map((request) => (
            <li key={request.id}>
              <button
                type="button"
                onClick={() => requestActions.open(request)}
                className="state-layer flex w-full items-center gap-3 rounded-card px-3 py-2 text-left focus-visible:-outline-offset-2"
              >
                <MethodPill method={pillLabel(request.draft)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{request.name}</span>
                  <span className="block truncate font-mono text-xs text-on-surface-variant">{request.draft.url}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import { useState } from "react";

import { Dialog, filledButtonClass, textButtonClass } from "../../lib/ui/Dialog";
import { fieldClass } from "../../lib/ui/forms";
import { useCollections } from "../collections/collections";
import { useSaveDialog, type SaveRequestChoice } from "./saveFlow";

const newCollection = "__new_collection__";

function SaveForm({
  initialName,
  initialCollectionId,
  resolve,
}: {
  initialName: string;
  initialCollectionId: string | null;
  resolve: (choice: SaveRequestChoice | null) => void;
}) {
  const collections = useCollections().data ?? [];
  const [name, setName] = useState(initialName);
  const [picked, setPicked] = useState<string | null>(initialCollectionId);
  const [newName, setNewName] = useState("");

  // Default to the first collection; with none yet, the only option is a new one.
  // A stale choice falls back the same way.
  const selected =
    picked !== null && (picked === newCollection || collections.some((c) => c.id === picked))
      ? picked
      : collections[0]?.id ?? newCollection;

  const submit = () =>
    resolve(
      selected === newCollection
        ? { name, collectionId: null, newCollectionName: newName }
        : { name, collectionId: selected, newCollectionName: null },
    );

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && resolve(null)}
      title="Save request"
      actions={
        <>
          <button type="button" className={textButtonClass} onClick={() => resolve(null)}>
            Cancel
          </button>
          <button type="submit" form="save-request" className={filledButtonClass}>
            Save
          </button>
        </>
      }
    >
      <form
        id="save-request"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex flex-col gap-4"
      >
        <label className="block text-sm">
          <span className="text-on-surface-variant">Request name</span>
          <input
            autoFocus
            value={name}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setName(e.target.value)}
            className={`${fieldClass} mt-1`}
          />
        </label>
        <label className="block text-sm">
          <span className="text-on-surface-variant">Collection</span>
          <select value={selected} onChange={(e) => setPicked(e.target.value)} className={`${fieldClass} mt-1`}>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value={newCollection}>New collection…</option>
          </select>
        </label>
        {selected === newCollection ? (
          <label className="block text-sm">
            <span className="text-on-surface-variant">Collection name</span>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} className={`${fieldClass} mt-1`} />
          </label>
        ) : null}
      </form>
    </Dialog>
  );
}

/** Shows the Save request dialog while a save is waiting for a choice. */
export function RequestDialogHost() {
  const request = useSaveDialog((s) => s.request);
  if (!request) return null;
  return <SaveForm initialName={request.initialName} initialCollectionId={request.initialCollectionId} resolve={request.resolve} />;
}

import { useNavigate } from "@tanstack/react-router";
import { Upload } from "lucide-react";
import { Tabs } from "radix-ui";
import { useState } from "react";

import { Dialog, filledButtonClass, outlinedButtonClass, textButtonClass } from "../../lib/ui/Dialog";
import { errorTextClass, fieldClass } from "../../lib/ui/forms";
import { useCurrentProject } from "../project/project";
import { requestPath } from "../requests/requests";
import { closeImportDialog, useImportDialog } from "./dialogState";
import { importActions, type ImportSummary } from "./controller";

const trigger =
  "flex h-10 flex-1 items-center justify-center text-sm whitespace-nowrap border-b-2 border-transparent text-on-surface-variant hover:bg-surface-highest data-[state=active]:border-primary data-[state=active]:text-on-surface";

function Summary({ summary }: { summary: ImportSummary }) {
  const count = summary.importedCount;
  const noun = count === 1 ? "request" : "requests";
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p>
        Imported {count} {noun}
        {summary.collectionName === null ? "." : ` into "${summary.collectionName}".`}
      </p>
      {summary.skipped.length > 0 ? (
        <>
          <h3 className="text-sm font-medium">Skipped ({summary.skipped.length})</h3>
          <ul className="max-h-52 overflow-y-auto text-[13px] text-on-surface-variant">
            {summary.skipped.map((note, index) => (
              // The same note can repeat (one per request), so the position is part of the key.
              // oxlint-disable-next-line react/no-array-index-key
              <li key={`${index}-${note}`} className="mb-1">
                • {note}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function ImportForm() {
  const navigate = useNavigate();
  const project = useCurrentProject().data;
  const [tab, setTab] = useState("curl");
  const [command, setCommand] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  const importCurl = async () => {
    const result = await importActions.importCurl(command);
    if (!result.ok) {
      setError(result.failure.message);
      return;
    }
    setError(null);
    // The request is open in a new tab: show it. A clean import closes the dialog;
    // one with skipped parts stays open to list them.
    void navigate({ to: requestPath });
    if (result.value.skipped.length === 0) closeImportDialog();
    else setSummary(result.value);
  };

  const importPostman = async () => {
    if (!project) {
      setError("Open a project first.");
      return;
    }
    setBusy(true);
    setError(null);
    const result = await importActions.importPostman(project.id);
    setBusy(false);
    if (!result.ok) setError(result.failure.message);
    else if (result.value) setSummary(result.value);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && closeImportDialog()}
      title="Import"
      width={520}
      actions={
        <>
          <button type="button" className={textButtonClass} onClick={closeImportDialog}>
            {summary ? "Done" : "Cancel"}
          </button>
          {!summary && tab === "curl" ? (
            <button type="button" className={filledButtonClass} onClick={() => void importCurl()}>
              Import
            </button>
          ) : null}
        </>
      }
    >
      {summary ? (
        <Summary summary={summary} />
      ) : (
        <Tabs.Root value={tab} onValueChange={setTab}>
          <Tabs.List aria-label="Import source" className="flex">
            <Tabs.Trigger value="curl" className={trigger}>
              cURL
            </Tabs.Trigger>
            <Tabs.Trigger value="postman" className={trigger}>
              Postman
            </Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="curl" className="mt-4 h-44 outline-none">
            <textarea
              aria-label="cURL command"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="curl -X POST 'https://api.test/users' …"
              className={`${fieldClass} h-full resize-none py-2 font-mono text-[13px]`}
            />
          </Tabs.Content>
          <Tabs.Content value="postman" className="mt-4 flex h-44 flex-col items-center justify-center gap-3 outline-none">
            {busy ? (
              <div
                role="progressbar"
                aria-label="Importing"
                className="size-8 animate-spin rounded-full border-4 border-outline-variant border-t-primary"
              />
            ) : (
              <>
                <p className="text-center text-sm">Choose a Postman Collection v2.1 (.json) file.</p>
                <button type="button" className={`${outlinedButtonClass} gap-2`} onClick={() => void importPostman()}>
                  <Upload size={18} aria-hidden /> Choose file
                </button>
              </>
            )}
          </Tabs.Content>
          {error ? <p role="alert" className={`${errorTextClass} mt-2`}>{error}</p> : null}
        </Tabs.Root>
      )}
    </Dialog>
  );
}

/** Mounted once in the shell; renders the dialog while it is open. */
export function ImportDialogHost() {
  const open = useImportDialog((s) => s.open);
  return open ? <ImportForm /> : null;
}

import { useEffect, useState } from "react";

import { saveRequestDrafts } from "../../../lib/ipc/drafts";
import { acknowledgeLegacyImport, legacyImportReport, type ImportReport } from "../../../lib/ipc/legacy";
import { Dialog, filledButtonClass } from "../../../components/dialog/Dialog";
import { showFailure } from "../../../components/toast/toast";
import { useDialogValue } from "../../../components/dialog/useDialogValue";
import { draftsFromLegacy } from "../services/drafts";

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

/** What was carried over, in words. Nothing here is a value. */
export function importedLines(report: ImportReport): string[] {
  return [
    report.settings ? "Request settings" : null,
    report.labPreferences > 0 ? "MCP Lab preferences" : null,
    report.selection > 0 ? "Your last organization and project" : null,
    report.environmentSecrets > 0 ? plural(report.environmentSecrets, "environment with secret values", "environments with secret values") : null,
    report.serverSecrets > 0 ? plural(report.serverSecrets, "MCP server with secret values", "MCP servers with secret values") : null,
    report.launchApprovals > 0 ? plural(report.launchApprovals, "MCP launch approval", "MCP launch approvals") : null,
    report.drafts.length > 0 ? plural(report.drafts.length, "unsaved request", "unsaved requests") : null,
  ].filter((line) => line !== null);
}

/** Tells the user, once, what the first start copied from the earlier version. */
export function LegacyImportNotice() {
  const [found, setReport] = useState<ImportReport | null>(null);
  const report = useDialogValue(found);
  useEffect(() => {
    let current = true;
    void legacyImportReport().then((result) => {
      // oxlint-disable-next-line react/set-state-in-effect
      if (current) setReport(result);
    });
    return () => {
      current = false;
    };
  }, []);
  if (report === null) return null;

  const close = async () => {
    const { drafts } = draftsFromLegacy(report.drafts);
    if (drafts.length > 0) {
      const saved = await saveRequestDrafts(drafts);
      if (!saved.ok) return showFailure(saved.failure);
    }
    const done = await acknowledgeLegacyImport();
    if (!done.ok) return showFailure(done.failure);
    setReport(null);
  };

  const lines = importedLines(report);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) void close();
      }}
      title="Imported from the earlier version"
      width={480}
      actions={
        <button type="button" className={filledButtonClass} onClick={() => void close()}>
          Got it
        </button>
      }
    >
      <div className="space-y-3 text-sm">
        {lines.length > 0 ? (
          <>
            <p>These were copied from API Caffeine 2.0. The earlier version is untouched.</p>
            <ul className="list-disc pl-5">
              {lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <p>Sign in once: your account session is not copied.</p>
          </>
        ) : null}
        {report.guestSession ? (
          <p>
            The earlier version was signed in as a guest, and guest work cannot be opened here. Open the earlier
            version, sign up with GitHub or email to keep that work, then sign in here.
          </p>
        ) : null}
        {report.skipped.length > 0 ? (
          <div>
            <p>Not copied:</p>
            <ul className="list-disc pl-5">
              {report.skipped.map((s) => (
                <li key={`${s.item}-${s.reason}`}>
                  {s.item}: {s.reason}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

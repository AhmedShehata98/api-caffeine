import { useEffect, useState } from "react";

import { currentVersion } from "../../../lib/ipc/updater";
import { filledButtonClass, outlinedButtonClass } from "../../../components/buttons";
import { SettingsGroup } from "../../settings/settings";
import { installOrReport } from "../services/installOrReport";
import { checkForUpdate, useUpdates, type UpdateState } from "../store/updates";

function statusText(state: UpdateState): string {
  switch (state.status) {
    case "checking":
      return "Checking for updates…";
    case "downloading":
      return `Downloading v${state.version}${state.progress === null ? "…" : ` · ${state.progress}%`}`;
    case "ready":
      return `v${state.version} is ready to install.`;
    case "installing":
      return `Installing v${state.version}…`;
    case "idle":
      return state.last === null ? "You have the latest version." : "";
  }
}

/** The Updates group on the Settings screen: the running version, the state of the update and a check on demand. */
export function UpdatesSection({ confirmLeaving }: { confirmLeaving: () => Promise<boolean> }) {
  const state = useUpdates((s) => s.state);
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void currentVersion().then((found) => {
      if (current) setVersion(found);
    });
    return () => {
      current = false;
    };
  }, []);
  const failure = state.status === "idle" ? state.last : null;

  return (
    <SettingsGroup title="Updates" subtitle="New versions download in the background and install when you choose.">
      <div className="flex min-h-10 items-center justify-between gap-4">
        <div className="min-w-0 text-sm">
          <p>{version === null ? "API Caffeine" : `API Caffeine v${version}`}</p>
          <p role="status" className="text-xs text-on-surface-variant">
            {statusText(state)}
          </p>
          {failure ? (
            <p role="alert" className="text-xs text-error">
              {failure}
            </p>
          ) : null}
        </div>
        {state.status === "ready" ? (
          <button type="button" className={filledButtonClass} onClick={() => void installOrReport(confirmLeaving)}>
            Install and restart
          </button>
        ) : (
          <button
            type="button"
            className={outlinedButtonClass}
            disabled={state.status !== "idle"}
            onClick={() => void checkForUpdate()}
          >
            Check for updates
          </button>
        )}
      </div>
    </SettingsGroup>
  );
}

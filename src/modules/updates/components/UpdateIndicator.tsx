import { ArrowDownToLine } from "lucide-react";

import { ProgressRing } from "../../../components/Progress";
import { Tooltip } from "../../../components/Tooltip";
import { installOrReport } from "../services/installOrReport";
import { useUpdates } from "../store/updates";

/**
 * The app update, as a small circle in the nav rail: a ring while it downloads, then a download arrow that
 * installs it and restarts. Nothing when there is no update. `confirmLeaving` asks about unsaved work first.
 */
export function UpdateIndicator({ confirmLeaving }: { confirmLeaving: () => Promise<boolean> }) {
  const state = useUpdates((s) => s.state);
  if (state.status === "idle" || state.status === "checking") return null;

  if (state.status === "ready") {
    const label = `Update to v${state.version}`;
    return (
      <Tooltip text={label}>
        <button
          type="button"
          aria-label={label}
          onClick={() => void installOrReport(confirmLeaving)}
          className="state-layer inline-flex size-8 shrink-0 animate-fade-in items-center justify-center rounded-full bg-primary text-on-primary [--state-color:var(--c-scrim)] pointer-coarse:size-12"
        >
          <ArrowDownToLine size={18} aria-hidden />
        </button>
      </Tooltip>
    );
  }

  const progress = state.status === "downloading" ? state.progress : null;
  const label = `${state.status === "downloading" ? "Downloading" : "Installing"} v${state.version}`;
  return (
    <Tooltip text={progress === null ? label : `${label} · ${progress}%`}>
      <ProgressRing label={label} value={progress} tabIndex={0} />
    </Tooltip>
  );
}

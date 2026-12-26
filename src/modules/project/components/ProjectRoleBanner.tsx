import { useState } from "react";

import { NoticeBanner } from "../../../components/NoticeBanner";
import type { ProjectRole } from "../services/models";
import { viewerTooltip } from "../constants/access";
import { useCurrentProjectRole } from "../hooks/useCurrentProjectRole";

interface State {
  previous: ProjectRole | null;
  changed: boolean;
  dismissed: boolean;
}

/** Tells a viewer they cannot edit; louder when the role was just lowered. */
export function ProjectRoleBanner() {
  const role = useCurrentProjectRole().data;
  const [state, setState] = useState<State>({ previous: null, changed: false, dismissed: false });

  if (role && role !== state.previous) {
    // Editor -> viewer while connected is a change worth a warning; becoming editor clears it.
    const lowered = state.previous === "editor" && role === "viewer";
    setState({
      previous: role,
      changed: lowered ? true : role === "editor" ? false : state.changed,
      dismissed: lowered ? false : state.dismissed,
    });
  }

  if (role !== "viewer" || state.dismissed) return null;
  return (
    <div className="px-4 pt-2">
      <NoticeBanner
        tone={state.changed ? "warning" : "info"}
        message={state.changed ? "Your role changed to Viewer. You can read this project but not edit." : viewerTooltip}
        onDismiss={state.changed ? () => setState({ ...state, dismissed: true }) : undefined}
      />
    </div>
  );
}

import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { showFailure, useToasts } from "../components/toast/toast";
import { discardEnvironmentEdits } from "../modules/environments/environments";
import { keepUnsavedTabs, useRequestTabs } from "../modules/requests/requests";
import { discardStreamDrafts } from "../modules/streaming/streaming";
import {
  projectController,
  refreshCurrentProjectRole,
  useCurrentProject,
  useCurrentProjectRole,
} from "../modules/project/project";

/**
 * Watches the user's role in the open project. When the window gets focus back the role is
 * read again; "no role" means access was removed, so the project is closed and the user lands
 * on one they can open. Renders nothing.
 */
export function ProjectAccessGuard() {
  const navigate = useNavigate();
  const project = useCurrentProject().data;
  const role = useCurrentProjectRole();
  const handling = useRef(false);

  useEffect(() => {
    const onFocus = () => void refreshCurrentProjectRole();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  const removed = role.isSuccess && role.data === null && project !== undefined;
  useEffect(() => {
    if (!removed || handling.current) return;
    handling.current = true;
    void (async () => {
      // Unsaved edits stay on this device, then the tabs close.
      const kept = await keepUnsavedTabs();
      if (!kept.ok) showFailure(kept.failure);
      const saved = kept.ok ? kept.value : 0;
      useRequestTabs.getState().closeAll();
      // They cannot be saved any more, and would hold up the navigation below.
      discardEnvironmentEdits();
      discardStreamDrafts();
      await projectController.open(null);
      await navigate({ to: "/collections" });
      useToasts
        .getState()
        .show(
          saved === 0
            ? "You were removed from this project"
            : `You were removed from this project. ${saved} unsaved ${
                saved === 1 ? "request was" : "requests were"
              } kept on this device.`,
        );
      handling.current = false;
    })();
  }, [removed, navigate]);

  return null;
}

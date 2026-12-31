import { useNavigate } from "@tanstack/react-router";

import { outlinedButtonClass } from "../../../components/buttons";
import { streamingEnabled } from "../../../lib/features";
import { openInStreaming } from "../../../lib/workspace";
import { useCurrentProject } from "../../project/project";
import { cancelActiveRequest } from "../services/send";
import { activeTab, useRequestTabs } from "../store/tabs";

/**
 * For a reply that is a stream of events: the same request as a connection that shows the
 * events as they arrive. The request keeps what it has.
 */
export function OpenInStreaming() {
  const navigate = useNavigate();
  const projectId = useCurrentProject().data?.id;
  const draft = useRequestTabs((s) => activeTab(s)?.draft);
  if (!streamingEnabled || !projectId || !draft || draft.body.graphql) return null;
  return (
    <button
      type="button"
      className={outlinedButtonClass}
      onClick={() => {
        // A request still waiting would only be read twice.
        cancelActiveRequest();
        const path = openInStreaming(projectId, draft);
        if (path) void navigate({ to: path });
      }}
    >
      Open in Streaming
    </button>
  );
}

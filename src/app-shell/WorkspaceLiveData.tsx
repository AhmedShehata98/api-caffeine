import { useEffect } from "react";

import { applyCollectionChange } from "../modules/collections/collections";
import { scheduleEnvironmentRefresh } from "../modules/environments/environments";
import { applyPipelineChange } from "../modules/pipelines/pipelines";
import { subscribeProjectChanges, useCurrentProject } from "../modules/project/project";
import { RequestTabsSync, applyRequestChange } from "../modules/requests/requests";
import { applyStreamConnectionChange } from "../modules/streaming/streaming";

/** Feeds teammates' changes into each module's cache. Shows nothing. */
export function WorkspaceLiveData() {
  const projectId = useCurrentProject().data?.id;
  useEffect(() => {
    if (!projectId) return undefined;
    return subscribeProjectChanges((change) => {
      applyCollectionChange(projectId, change);
      applyRequestChange(projectId, change);
      scheduleEnvironmentRefresh(projectId, change);
      applyPipelineChange(projectId, change);
      applyStreamConnectionChange(projectId, change);
    });
  }, [projectId]);
  return <RequestTabsSync />;
}

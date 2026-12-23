import { Plus } from "lucide-react";
import { useEffect } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";

import { filledButtonClass } from "../../lib/ui/Dialog";
import { useSettingsStore } from "../settings/settings";
import { useCurrentProject } from "../project/project";
import { RequestEditor } from "./RequestEditor";
import { ResponseViewer } from "./ResponseViewer";
import { saveActiveRequest } from "./saveFlow";
import { sendActiveRequest } from "./send";
import { activeTab, useRequestTabs } from "./tabs";

function NoOpenRequests() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4">
      <p className="font-headline text-lg">No open requests</p>
      <button type="button" onClick={() => useRequestTabs.getState().openNew()} className={`${filledButtonClass} gap-2`}>
        <Plus size={18} aria-hidden /> New request
      </button>
    </div>
  );
}

/** Editor and response, side by side or stacked. Ctrl+Enter sends and Ctrl+S saves. */
export function RequestScreen() {
  const tab = useRequestTabs(activeTab);
  const stacked = useSettingsStore((s) => s.settings.stackedLayout);
  const projectId = useCurrentProject().data?.id;

  useEffect(() => {
    if (!projectId) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.shiftKey) return;
      if (event.key === "Enter") {
        event.preventDefault();
        void sendActiveRequest(projectId);
      } else if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveActiveRequest(projectId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [projectId]);

  if (!tab) return <NoOpenRequests />;
  const handle = stacked
    ? "h-1.5 cursor-row-resize bg-outline-variant hover:bg-primary"
    : "w-1.5 cursor-col-resize bg-outline-variant hover:bg-primary";
  return (
    // Re-created on a layout change, so the split starts again at its ratio.
    <Group key={stacked ? "stacked" : "side"} orientation={stacked ? "vertical" : "horizontal"} className="h-full">
      <Panel defaultSize="55%" minSize={stacked ? 220 : 320}>
        <RequestEditor key={`editor-${tab.id}`} draft={tab.draft} sendState={tab.sendState} />
      </Panel>
      <Separator className={handle} />
      <Panel minSize={stacked ? 160 : 280}>
        <ResponseViewer key={`response-${tab.id}`} state={tab.sendState} currentSchema={tab.draft.responseSchemaSource} />
      </Panel>
    </Group>
  );
}

import { Plus } from "lucide-react";
import { useEffect } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";

import { filledButtonClass } from "../../../components/dialog/Dialog";
import { separatorClass } from "../../../components/separator";
import { useSettingsStore } from "../../settings/settings";
import { useCurrentProject } from "../../project/project";
import { RequestEditor } from "../components/RequestEditor";
import { ResponseViewer } from "../components/ResponseViewer";
import { saveActiveRequest } from "../services/saveFlow";
import { sendActiveRequest } from "../services/send";
import { activeTab, useRequestTabs } from "../store/tabs";

function NoOpenRequests() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4">
      <h1 className="font-headline text-title-l">No open requests</h1>
      <button type="button" onClick={() => useRequestTabs.getState().openNew()} className={filledButtonClass}>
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
    ? `h-1.5 cursor-row-resize ${separatorClass}`
    : `w-1.5 cursor-col-resize ${separatorClass}`;
  return (
    <div className="h-full">
      <h1 className="sr-only">{tab.name}</h1>
      {/* Re-created on a layout change, so the split starts again at its ratio. */}
      <Group key={stacked ? "stacked" : "side"} orientation={stacked ? "vertical" : "horizontal"} className="h-full">
        <Panel defaultSize="55%" minSize={stacked ? 220 : 320}>
          <RequestEditor key={`editor-${tab.id}`} draft={tab.draft} sendState={tab.sendState} />
        </Panel>
        <Separator aria-label="Resize the panes" className={handle} />
        <Panel minSize={stacked ? 160 : 280}>
          <ResponseViewer key={`response-${tab.id}`} state={tab.sendState} currentSchema={tab.draft.responseSchemaSource} />
        </Panel>
      </Group>
    </div>
  );
}
